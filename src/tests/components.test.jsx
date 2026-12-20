import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Avatar } from '../Avatar';
import { BarChart, DonutChart, LineChart } from '../Charts';
import StudentPlanner from '../StudentPlanner';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('charts', () => {
  it('draws one bar per item with its value', () => {
    render(<BarChart data={[{ label: 'FY', value: 3 }, { label: 'SY', value: 0 }]} />);
    expect(screen.getByText('FY')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
  });
  it('shows the total in a donut and a legend', () => {
    render(<DonutChart data={[{ label: 'On time', value: 4 }, { label: 'Late', value: 1 }]} />);
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.getAllByText(/On time/).length).toBeGreaterThan(0);
  });
  it('renders a line chart without data points crashing', () => {
    const { container } = render(<LineChart data={[{ label: '12-01', value: 0 }, { label: '12-02', value: 2 }]} />);
    expect(container.querySelectorAll('circle')).toHaveLength(2);
  });
});

describe('Avatar', () => {
  it('shows initials without a picture and the picture when there is one', () => {
    const { rerender, container } = render(<Avatar user={{ name: 'Mira Desai' }} />);
    expect(screen.getByText('MD')).toBeTruthy();
    rerender(<Avatar user={{ name: 'Mira Desai', avatar: 'data:image/png;base64,AAAA' }} />);
    expect(container.querySelector('img')).toBeTruthy();
  });
});

describe('StudentPlanner', () => {
  const today = new Date();
  const deadline = new Date(today.getTime() + 3 * 86400000).toISOString();
  const planner = (plans = []) => ({ dailyHours: 3, items: [{ assignmentId: 'a1', title: 'Report', subject: 'Cloud', deadline, estimatedHours: 4, plans, plannedHours: plans.reduce((sum, plan) => sum + plan.hours, 0), remainingHours: 4 - plans.reduce((sum, plan) => sum + plan.hours, 0) }] });
  beforeEach(() => { sessionStorage.setItem('assigntrackToken', 't'); });

  it('lists pending work and how much is left to plan', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => planner() })));
    render(<StudentPlanner />);
    expect(await screen.findByText('Report')).toBeTruthy();
    expect(screen.getByText(/4h left to plan/)).toBeTruthy();
  });
  it('auto-plan splits a 4h task over two days when the daily limit is 3h', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
      if (options.method === 'PUT') { calls.push(JSON.parse(options.body)); return { ok: true, json: async () => planner([{ date: calls[0].plannedDate, hours: calls[0].hours }]) }; }
      return { ok: true, json: async () => planner() };
    }));
    render(<StudentPlanner />);
    fireEvent.click(await screen.findByRole('button', { name: /Auto-plan/ }));
    await waitFor(() => expect(calls.length).toBe(2));
    expect(calls.reduce((sum, call) => sum + call.hours, 0)).toBeCloseTo(4);
    expect(Math.max(...calls.map((call) => call.hours))).toBeLessThanOrEqual(3);
  });
});

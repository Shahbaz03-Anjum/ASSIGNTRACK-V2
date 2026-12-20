import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

// Minimal in-memory stand-in for the parts of the MongoDB driver the store uses.
function fakeMongo() {
  const data = {};
  const col = (name) => (data[name] ||= new Map());
  return {
    data,
    collection: (name) => ({
      find: () => ({ toArray: async () => [...col(name).values()].map((doc) => structuredClone(doc)) }),
      bulkWrite: async (ops) => {
        for (const op of ops) {
          if (op.replaceOne) col(name).set(op.replaceOne.filter._id, structuredClone(op.replaceOne.replacement));
          if (op.deleteMany) op.deleteMany.filter._id.$in.forEach((key) => col(name).delete(key));
        }
      },
    }),
  };
}

describe('MongoDB persistence', async () => {
  const { createMongoPersistence, COLLECTIONS } = await import('../lib/store.js');
  const empty = () => Object.fromEntries(COLLECTIONS.map((name) => [name, []]));

  it('writes new, changed and removed documents and reloads them', async () => {
    const mongo = fakeMongo();
    const first = createMongoPersistence(mongo);
    const state = empty();
    state.users.push({ id: 'u1', name: 'A' }, { id: 'u2', name: 'B' });
    await first.flush(state);
    assert.equal(mongo.data.users.size, 2);
    assert.equal(mongo.data.users.get('u1')._id, 'u1');

    state.users[0].name = 'A2';
    state.users.pop();
    state.subjects.push({ id: 's1', title: 'Maths' });
    await first.flush(state);
    assert.equal(mongo.data.users.size, 1);
    assert.equal(mongo.data.users.get('u1').name, 'A2');
    assert.equal(mongo.data.subjects.size, 1);

    const reloaded = await createMongoPersistence(mongo).load();
    assert.deepEqual(reloaded.users, [{ id: 'u1', name: 'A2' }]);
    assert.deepEqual(reloaded.subjects, [{ id: 's1', title: 'Maths' }]);
  });

  it('skips unchanged documents', async () => {
    const mongo = fakeMongo();
    const persistence = createMongoPersistence(mongo);
    const state = empty();
    state.users.push({ id: 'u1', name: 'A' });
    await persistence.flush(state);
    let writes = 0;
    const original = mongo.collection;
    mongo.collection = (name) => ({ ...original(name), bulkWrite: async (...args) => { writes += 1; return original(name).bulkWrite(...args); } });
    await persistence.flush(state);
    assert.equal(writes, 0);
  });
});

import { useState } from "react";
import { FileUp, Plus, Trash2 } from "lucide-react";
import { api } from "./api";
import { groupByYear, subjectLabel } from "./subjects";
import "./question-form.css";

const emptyQuestion = () => ({
  questionText: "",
  type: "MCQ",
  options: ["", "", "", ""],
  correctAnswer: "",
  marks: 1,
  source: "manual",
});
// Date inputs start from the present moment, in the format a datetime-local input expects.
const localStamp = (date) => {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
// Today at 23:59 by default, so the form already carries the present date.
const defaultDeadline = () => { const end = new Date(); end.setHours(23, 59, 0, 0); return localStamp(end); };
const MARK_OPTIONS = Array.from({ length: 200 }, (_, index) => (index + 1) / 2);

function Field({ label, children }) {
  return (
    <label className="form-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function QuestionCard({ question, index, update, remove }) {
  const set = (key, value) => update(index, { ...question, [key]: value });
  return (
    <article className="question-card">
      <div className="question-card-heading">
        <strong>Question {index + 1}</strong>
        <button
          type="button"
          className="secondary-button"
          onClick={() => remove(index)}
        >
          <Trash2 size={15} /> Remove
        </button>
      </div>
      <Field label="Question text">
        <textarea
          required
          value={question.questionText}
          onChange={(event) => set("questionText", event.target.value)}
        />
      </Field>
      <div className="form-grid">
        <Field label="Question type">
          <select
            value={question.type}
            onChange={(event) => set("type", event.target.value)}
          >
            <option value="MCQ">Multiple Choice</option>
            <option value="Short Answer">Short Answer</option>
            <option value="Long Answer">Long Answer</option>
          </select>
        </Field>
        <Field label="Marks">
          <select
            required
            value={question.marks}
            onChange={(event) => set("marks", event.target.value)}
          >
            {MARK_OPTIONS.map((mark) => (
              <option key={mark} value={mark}>
                {mark}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {question.type === "MCQ" && (
        <>
          <div className="question-options">
            {question.options.map((option, optionIndex) => (
              <Field
                key={String.fromCharCode(65 + optionIndex)}
                label={`Option ${String.fromCharCode(65 + optionIndex)}`}
              >
                <input
                  required
                  value={option}
                  onChange={(event) =>
                    set(
                      "options",
                      question.options.map((item, itemIndex) =>
                        itemIndex === optionIndex ? event.target.value : item,
                      ),
                    )
                  }
                />
              </Field>
            ))}
          </div>
          <Field label="Correct answer">
            <select
              required
              value={question.correctAnswer}
              onChange={(event) => set("correctAnswer", event.target.value)}
            >
              <option value="">Select correct answer</option>
              {["A", "B", "C", "D"].map((answer) => (
                <option key={answer} value={answer}>
                  Option {answer}
                </option>
              ))}
            </select>
          </Field>
        </>
      )}
    </article>
  );
}

function ImportedQuestions({ questions, setQuestions }) {
  const update = (index, next) =>
    setQuestions((current) =>
      current.map((question, itemIndex) =>
        itemIndex === index ? next : question,
      ),
    );
  const remove = (index) =>
    setQuestions((current) =>
      current.filter((_, itemIndex) => itemIndex !== index),
    );
  return questions.length ? (
    <section className="question-bank-review">
      <div className="question-bank-heading">
        <h3>Imported Questions ({questions.length})</h3>
        <div>
          <button
            type="button"
            className="secondary-button"
            onClick={() =>
              setQuestions((current) =>
                current.map((question) => ({ ...question, selected: true })),
              )
            }
          >
            Select All
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() =>
              setQuestions((current) =>
                current.map((question) => ({ ...question, selected: false })),
              )
            }
          >
            Clear Selection
          </button>
        </div>
      </div>
      {questions.map((question, index) => (
        <div className="imported-question" key={question.id || index}>
          <label className="question-select">
            <input
              type="checkbox"
              checked={question.selected !== false}
              onChange={(event) =>
                update(index, { ...question, selected: event.target.checked })
              }
            />
            <span>Include</span>
          </label>
          <QuestionCard
            question={question}
            index={index}
            update={update}
            remove={remove}
          />
        </div>
      ))}
    </section>
  ) : null;
}

export default function QuestionAssignmentForm({
  subjects,
  students,
  onSaved,
}) {
  const [form, setForm] = useState({
    title: "",
    subjectId: subjects[0]?.id || "",
    description: "",
    instructions: "",
    deadline: defaultDeadline(),
    maximumMarks: 20,
    maxFileSize: 10,
    attemptsAllowed: 1,
    estimatedHours: "",
    allowedFileTypes: ["pdf", "docx", "zip"],
    targetClass: "all",
    studentIds: students.filter((student) => (subjects[0]?.studentIds || []).includes(student.id)).map((student) => student.id),
  });
  const [questions, setQuestions] = useState([emptyQuestion()]);
  const [imported, setImported] = useState([]);
  const [file, setFile] = useState(null);
  const [mode, setMode] = useState("questions");
  const [paper, setPaper] = useState(null);
  const [keyFile, setKeyFile] = useState(null);
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyMessage, setKeyMessage] = useState("");
  const [keyUpload, setKeyUpload] = useState(null);
  const [loadingImport, setLoadingImport] = useState(false);
  const [error, setError] = useState("");
  const change = (key, value) =>
    setForm((current) => ({ ...current, [key]: value }));
  const subject = subjects.find((item) => item.id === form.subjectId) || subjects[0];
  // Only the students of the chosen subject's batch can receive the assignment.
  const subjectStudents = students.filter((student) => (subject?.studentIds || []).includes(student.id));
  const selectClass = (targetClass) => {
    change("targetClass", targetClass);
    if (targetClass !== "individual") change("studentIds", subjectStudents.map((student) => student.id));
  };
  const selectSubject = (subjectId) => {
    const next = subjects.find((item) => item.id === subjectId);
    setForm((current) => ({ ...current, subjectId, targetClass: "all", studentIds: students.filter((student) => (next?.studentIds || []).includes(student.id)).map((student) => student.id) }));
  };
  const selectedImported = imported.filter(
    (question) => question.selected !== false,
  );
  // The blank starter card only counts while nothing has been imported, so importing never adds an extra empty slot.
  const keepBlankCard = (list) => list.length === 1 && !imported.length;
  const manualQuestions = questions.filter(
    (question) => question.questionText || keepBlankCard(questions),
  );
  const finalQuestions = [...selectedImported, ...manualQuestions];
  const totalMarks = finalQuestions.reduce(
    (sum, question) => sum + Number(question.marks || 0),
    0,
  );
  const updateManual = (index, next) =>
    setQuestions((current) =>
      current.map((question, itemIndex) =>
        itemIndex === index ? next : question,
      ),
    );
  const importQuestions = async () => {
    if (!file)
      return setError("Choose a PDF, DOCX, or Excel question bank first.");
    setLoadingImport(true);
    setError("");
    try {
      const body = new FormData();
      body.append("file", file);
      const result = await api("/question-banks/import", {
        method: "POST",
        body,
      });
      setImported(
        result.questions.map((question) => ({ ...question, selected: true })),
      );
      // Drop the untouched starter card so the imported questions are not followed by an empty slot.
      setQuestions((current) => current.filter((question) => question.questionText.trim() || question.options?.some((option) => option.trim())));
    } catch (importError) {
      setError(importError.message);
    } finally {
      setLoadingImport(false);
    }
  };
  // Reads an answer key file and fills in the correct option of the multiple-choice questions, in question order.
  const applyAnswerKey = async () => {
    if (!keyFile) return setKeyMessage("Choose an answer key file first (PDF, DOCX or Excel).");
    setKeyBusy(true);
    setKeyMessage("");
    try {
      const body = new FormData();
      body.append("file", keyFile);
      const { answers } = await api("/question-banks/answer-key", { method: "POST", body });
      const order = [
        ...imported.map((question, index) => ({ question, index, list: "imported" })).filter((item) => item.question.selected !== false),
        ...questions.map((question, index) => ({ question, index, list: "manual" })).filter((item) => item.question.questionText || keepBlankCard(questions)),
      ];
      let applied = 0;
      const missing = [];
      const importedNext = imported.map((question) => ({ ...question }));
      const manualNext = questions.map((question) => ({ ...question }));
      order.forEach((item, position) => {
        const letter = answers[position + 1];
        if (item.question.type !== "MCQ") return;
        if (!letter) { missing.push(position + 1); return; }
        (item.list === "imported" ? importedNext : manualNext)[item.index].correctAnswer = letter;
        applied += 1;
      });
      setImported(importedNext);
      setQuestions(manualNext);
      setKeyMessage(applied ? `Answer key applied to ${applied} multiple-choice question${applied > 1 ? "s" : ""}.${missing.length ? ` No answer found for question ${missing.join(", ")}.` : ""} Check them below before creating.` : "The key was read, but there are no multiple-choice questions to apply it to yet. Add or import the questions first.");
    } catch (keyError) {
      setKeyMessage(keyError.message);
    } finally {
      setKeyBusy(false);
    }
  };
  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (!subjects.length)
      return setError(
        "No subjects assigned to you. Please contact the administrator.",
      );
    if (mode === "pdf") {
      if (!paper) return setError("Choose the PDF of questions to send to students.");
      if (!/\.pdf$/i.test(paper.name)) return setError("The question paper must be a PDF file.");
    } else {
      if (
        !finalQuestions.length ||
        finalQuestions.some((question) => !question.questionText.trim())
      )
        return setError("At least one question with text is required.");
      if (finalQuestions.some((question) => Number(question.marks) <= 0))
        return setError("Question marks must be greater than zero.");
      if (totalMarks > Number(form.maximumMarks))
        return setError("Total question marks cannot exceed maximum marks.");
    }
    try {
      if (mode === "pdf") {
        const body = new FormData();
        body.append("file", paper);
        const uploaded = await api("/faculty/question-paper", { method: "POST", body });
        let answerKey;
        if (keyUpload) {
          const keyBody = new FormData();
          keyBody.append("file", keyUpload);
          answerKey = (await api("/faculty/answer-key", { method: "POST", body: keyBody })).answerKey;
        }
        await api("/faculty/assignments", {
          method: "POST",
          body: JSON.stringify({ ...form, studentIds: form.targetClass === "individual" ? form.studentIds : [], questions: [], questionPaper: uploaded.questionPaper, ...(answerKey ? { answerKey } : {}) }),
        });
        return onSaved("Assignment created with the PDF question paper and students notified.");
      }
      const cleanQuestions = finalQuestions.map((question) => {
        const cleanQuestion = { ...question };
        delete cleanQuestion.selected;
        return cleanQuestion;
      });
      await api("/faculty/assignments", {
        method: "POST",
        body: JSON.stringify({ ...form, studentIds: form.targetClass === "individual" ? form.studentIds : [], questions: cleanQuestions }),
      });
      onSaved("Assignment created and students notified.");
    } catch (submitError) {
      setError(submitError.message);
    }
  };
  return (
    <form className="assignment-form panel" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Assignment title">
          <input
            required
            value={form.title}
            onChange={(event) => change("title", event.target.value)}
          />
        </Field>
        <Field label="Subject assigned by administrator">
          {subjects.length ? (
            <select
              required
              value={form.subjectId}
              onChange={(event) => selectSubject(event.target.value)}
            >
              {groupByYear(subjects).map((group) => (
                <optgroup key={group.code} label={`${group.name} (${group.code})`}>
                  {group.subjects.map((item) => (
                    <option key={item.id} value={item.id}>
                      {subjectLabel(item)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          ) : (
            <p className="form-error">
              No subjects assigned to you. Please contact the administrator.
            </p>
          )}
        </Field>
      </div>
      <Field label="Description">
        <textarea
          value={form.description}
          onChange={(event) => change("description", event.target.value)}
        />
      </Field>
      <Field label="Instructions">
        <textarea
          value={form.instructions}
          onChange={(event) => change("instructions", event.target.value)}
        />
      </Field>
      <div className="form-grid">
        <Field label="Deadline">
          <input
            type="datetime-local"
            required
            min={localStamp(new Date())}
            value={form.deadline}
            onChange={(event) => change("deadline", event.target.value)}
          />
        </Field>
        <Field label="Maximum marks">
          <input
            type="number"
            min="1"
            required
            value={form.maximumMarks}
            onChange={(event) => change("maximumMarks", event.target.value)}
          />
        </Field>
        <Field label="Maximum file size (MB)">
          <input
            type="number"
            min="1"
            value={form.maxFileSize}
            onChange={(event) => change("maxFileSize", event.target.value)}
          />
        </Field>
        <Field label="Estimated hours (for students' planner)">
          <input
            type="number"
            min="0"
            max="100"
            step="0.5"
            placeholder="Optional"
            value={form.estimatedHours}
            onChange={(event) => change("estimatedHours", event.target.value)}
          />
        </Field>
        <Field label="Submission attempts">
          <input
            type="number"
            min="1"
            max="5"
            value={form.attemptsAllowed}
            onChange={(event) => change("attemptsAllowed", event.target.value)}
          />
        </Field>
      </div>
      <Field label="Allowed file types">
        <input
          value={form.allowedFileTypes.join(", ")}
          onChange={(event) =>
            change(
              "allowedFileTypes",
              event.target.value
                .split(",")
                .map((value) => value.trim())
                .filter(Boolean),
            )
          }
        />
      </Field>
      <Field label={`Assign to${subject ? ` ${subject.academicYear || "TY"} students of ${subject.name}` : ""}`}>
        <select
          value={form.targetClass === "individual" ? "individual" : "all"}
          onChange={(event) => selectClass(event.target.value)}
        >
          <option value="all">Whole {subject?.academicYear || "TY"} class ({subjectStudents.length} students)</option>
          <option value="individual">Choose individual students</option>
        </select>
      </Field>
      {form.targetClass === "individual" && (
        <Field label="Assigned students">
          <select
            multiple
            value={form.studentIds}
            onChange={(event) =>
              change(
                "studentIds",
                [...event.target.selectedOptions].map((option) => option.value),
              )
            }
          >
            {subjectStudents.map((student) => (
              <option key={student.id} value={student.id}>
                {student.name} · Semester {student.semester || "-"}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="mode-switch" role="radiogroup" aria-label="How do you want to give the questions?">
        <label className={mode === "questions" ? "active" : ""}><input type="radio" name="mode" checked={mode === "questions"} onChange={() => setMode("questions")} /> Type or import questions (MCQ / short / long)</label>
        <label className={mode === "pdf" ? "active" : ""}><input type="radio" name="mode" checked={mode === "pdf"} onChange={() => setMode("pdf")} /> Send a PDF of questions</label>
      </div>
      {mode === "pdf" && (
        <section className="question-bank-import">
          <h3>Question paper (PDF)</h3>
          <p>Students download this PDF and upload their answers as a file. It is not an MCQ quiz, so you mark it yourself.</p>
          <input type="file" accept=".pdf,application/pdf" required onChange={(event) => setPaper(event.target.files?.[0] || null)} />
          {paper && <small>{paper.name} · {Math.max(1, Math.round(paper.size / 1024))} KB</small>}
          <h3 style={{ marginTop: 14 }}>Answer key (optional, private)</h3>
          <p>Only you and administrators can open it. Students never see it.</p>
          <input type="file" accept=".pdf,.docx,.doc,.xlsx,.xls" onChange={(event) => setKeyUpload(event.target.files?.[0] || null)} />
        </section>
      )}
      {mode === "questions" && <>
      <section className="question-bank-import">
        <h3>Import Question Bank</h3>
        <p>Upload an existing question bank. PDF, DOCX, or Excel.</p>
        <input
          type="file"
          accept=".pdf,.docx,.xlsx,.xls"
          onChange={(event) => setFile(event.target.files?.[0] || null)}
        />
        <button
          type="button"
          className="secondary-button"
          onClick={importQuestions}
          disabled={loadingImport}
        >
          {loadingImport ? (
            "Importing..."
          ) : (
            <>
              <FileUp size={16} /> Import Questions
            </>
          )}
        </button>
      </section>
      <ImportedQuestions questions={imported} setQuestions={setImported} />
      <section className="question-bank-import">
        <h3>Import Answer Key</h3>
        <p>Upload a key (PDF, DOCX or Excel) written like <code>1. B</code>, <code>2. C</code>, one per line. It fills in the correct option of the multiple-choice questions, in order.</p>
        <input type="file" accept=".pdf,.docx,.xlsx,.xls" onChange={(event) => setKeyFile(event.target.files?.[0] || null)} />
        <button type="button" className="secondary-button" onClick={applyAnswerKey} disabled={keyBusy}>
          {keyBusy ? "Reading..." : <><FileUp size={16} /> Apply answer key</>}
        </button>
        {keyMessage && <small>{keyMessage}</small>}
      </section>
      <section className="questions-section">
        <div className="question-section-heading">
          <h3>Questions</h3>
          <button
            type="button"
            className="secondary-button"
            onClick={() =>
              setQuestions((current) => [...current, emptyQuestion()])
            }
          >
            <Plus size={16} /> Add Question
          </button>
        </div>
        {!questions.length && <p className="question-empty">{imported.length ? "Imported questions are listed above. Use Add Question to type more." : "No questions yet. Use Add Question."}</p>}
        {questions.map((question, index) => (
          <QuestionCard
            key={index}
            question={question}
            index={index}
            update={updateManual}
            remove={(itemIndex) =>
              setQuestions((current) =>
                current.filter((_, currentIndex) => currentIndex !== itemIndex),
              )
            }
          />
        ))}
        <p className="question-total">
          Total Question Marks: <strong>{totalMarks}</strong>
        </p>
      </section>
      </>}
      {error && <p className="form-error">{error}</p>}
      <div className="form-actions">
        <button
          type="submit"
          className="primary-button"
          disabled={!subjects.length}
        >
          {" "}
          <Plus size={17} /> Create assignment
        </button>
      </div>
    </form>
  );
}

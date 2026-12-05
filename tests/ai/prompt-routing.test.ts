import { describe, it, expect } from "vitest";
import {
  DEFAULT_SYSTEM_PROMPT,
  PYTHON_SYSTEM_PROMPT,
  DIAGNOSTIC_FIX_SYSTEM_PROMPT,
  getSystemPrompt,
  isPythonPromptIntent,
} from "@/lib/ai-prompts";
import type { FileData, Message } from "@/types/workspace";

describe("AI Prompt Router & Stack Classification", () => {
  it("should default to DEFAULT_SYSTEM_PROMPT for standard web apps", () => {
    const messages: Message[] = [
      { role: "user", content: "Build a modern kanban board with drag and drop" },
    ];
    expect(getSystemPrompt(messages)).toBe(DEFAULT_SYSTEM_PROMPT);
  });

  it("should route to PYTHON_SYSTEM_PROMPT for FastAPI, Flask, Django, and Streamlit apps", () => {
    expect(
      getSystemPrompt([{ role: "user", content: "Create a REST API for book management using FastAPI" }])
    ).toBe(PYTHON_SYSTEM_PROMPT);
    expect(
      getSystemPrompt([{ role: "user", content: "Flask microservice for sentiment analysis" }])
    ).toBe(PYTHON_SYSTEM_PROMPT);
    expect(
      getSystemPrompt([{ role: "user", content: "Build a Django e-commerce backend" }])
    ).toBe(PYTHON_SYSTEM_PROMPT);
    expect(
      getSystemPrompt([{ role: "user", content: "Visualize stock prices with Streamlit and Pandas" }])
    ).toBe(PYTHON_SYSTEM_PROMPT);
  });

  it("should NOT switch to Python when building a React website or course landing page about Python", () => {
    expect(
      isPythonPromptIntent("Build a React landing page for a Python course")
    ).toBe(false);
    expect(
      getSystemPrompt([
        { role: "user", content: "Build a React landing page for a Python course" },
      ])
    ).toBe(DEFAULT_SYSTEM_PROMPT);
    expect(
      getSystemPrompt([
        { role: "user", content: "Create an interactive learning website for Python tutorials with Tailwind" },
      ])
    ).toBe(DEFAULT_SYSTEM_PROMPT);
  });

  it("should lock follow-up prompts on an existing Python workspace to PYTHON_SYSTEM_PROMPT even without Python keywords", () => {
    const existingPythonFiles: FileData = {
      title: "FastAPI Tasks",
      dependencies: {},
      files: {
        "/main.py": { code: "from fastapi import FastAPI\napp = FastAPI()" },
        "/requirements.txt": { code: "fastapi\nuvicorn" },
      },
    };
    const messages: Message[] = [
      { role: "user", content: "Build a FastAPI task manager" },
      { role: "assistant", content: "Created main.py" },
      { role: "user", content: "Change the primary button color to orange" },
    ];
    expect(getSystemPrompt(messages, existingPythonFiles)).toBe(PYTHON_SYSTEM_PROMPT);
  });

  it("should lock follow-up prompts on an existing React workspace to DEFAULT_SYSTEM_PROMPT even if mentioning Python", () => {
    const existingReactFiles: FileData = {
      title: "Dev Academy",
      dependencies: {},
      files: {
        "/src/App.jsx": { code: "export default function App() { return <main>Hi</main>; }" },
        "/package.json": { code: '{"name":"app"}' },
      },
    };
    const messages: Message[] = [
      { role: "user", content: "Build an interactive developer bootcamp site" },
      { role: "assistant", content: "Created /src/App.jsx" },
      { role: "user", content: "Add a FastAPI and Django curriculum section" },
    ];
    expect(getSystemPrompt(messages, existingReactFiles)).toBe(DEFAULT_SYSTEM_PROMPT);
  });

  it("should route React diagnostic prompts to DIAGNOSTIC_FIX_SYSTEM_PROMPT even when history mentions python", () => {
    const existingReactFiles: FileData = {
      title: "Web IDE",
      dependencies: {},
      files: {
        "/src/App.jsx": { code: "export default function App() { return <main />; }" },
      },
    };
    const messages: Message[] = [
      { role: "user", content: "Build a React site for a Python course" },
      { role: "user", content: "🚨 DIAGNOSTIC ERROR REPORT\nFile: /src/App.jsx\nUnexpected token" },
    ];
    expect(getSystemPrompt(messages, existingReactFiles)).toBe(DIAGNOSTIC_FIX_SYSTEM_PROMPT);
  });

  it("should inspect the most recent user message when no workspace files exist yet", () => {
    const messages: Message[] = [
      { role: "user", content: "Build a Python backend" },
      { role: "assistant", content: "Created main.py" },
      { role: "user", content: "Now build a React frontend with Tailwind" },
    ];
    expect(getSystemPrompt(messages)).toBe(DEFAULT_SYSTEM_PROMPT);
  });
});

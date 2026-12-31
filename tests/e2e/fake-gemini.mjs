// Answers like Gemini, slowly and for free, so browser tests can interrupt a real build.
// Words in the prompt steer it: PACE=300 waits 300 ms between files, FAIL answers with an error after that time, NAME=x titles the app.
import http from "node:http";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const answer = (parts, finishReason) => ({
    candidates: [{ content: { role: "model", parts }, ...(finishReason ? { finishReason } : {}), index: 0 }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10, totalTokenCount: 20 },
});
const file = (path, code) => `<file path="${path}">\n${code}\n</file>\n`;

/** How often each app was asked for, so a test can see that nothing was built twice. */
const builds = {};

http.createServer(async (req, res) => {
    if (req.method === "GET") return res.end(JSON.stringify(builds));
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw || "{}");
    const asked = JSON.stringify(body.contents ?? "");
    const word = (key, fallback) => [...asked.matchAll(new RegExp(`${key}=([\\w-]+)`, "g"))].at(-1)?.[1] ?? fallback;

    if (!req.url.includes("streamGenerateContent")) {
        res.setHeader("content-type", "application/json");
        return res.end(JSON.stringify(answer([{ text: "{}" }], "STOP")));
    }

    const name = word("NAME", "App");
    const pace = Number(word("PACE", "20"));
    const isAgent = Boolean(body.tools?.length);
    if (!isAgent || !asked.includes("functionResponse")) builds[name] = (builds[name] ?? 0) + 1;
    if (asked.includes("FAIL")) {
        await sleep(pace);
        res.writeHead(400, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: { code: 400, message: "Refused by the test", status: "INVALID_ARGUMENT" } }));
    }
    res.setHeader("content-type", "text/event-stream");
    let open = true;
    res.on("close", () => (open = false));
    const send = (parts, finish) => open && res.write(`data: ${JSON.stringify(answer(parts, finish))}\r\n\r\n`);

    const app = `export default function App() {\n  return <main><h1>${name} is ${asked.includes("DIAGNOSTIC ERROR REPORT") ? "repaired" : "ready"}</h1></main>;\n}`;
    if (isAgent) {
        if (asked.includes("functionResponse")) {
            send([{ functionCall: { name: "done_improving", args: { summary: `Polished ${name}.` } } }], "STOP");
        } else {
            for (let i = 0; i < 8 && open; i++) {
                send([{ text: `**Looking at part ${i}**\n\n`, thought: true }]);
                await sleep(pace);
            }
            send([{ functionCall: { name: "update_file", args: { path: "/src/App.jsx", code: app, reason: "polish" } } }], "STOP");
        }
        return res.end();
    }

    send([{ text: "**Planning the page**\n\nThinking.", thought: true }]);
    send([{ text: `<title>${name}</title>\n` }]);
    send([{ text: file("/src/App.jsx", app) }]);
    for (let i = 0; i < 8 && open; i++) {
        await sleep(pace);
        send([{ text: file(`/src/parts/Part${i}.jsx`, `export default function Part${i}() {\n  return <p>Part ${i}</p>;\n}`) }]);
    }
    send([{ text: `<summary>\nBuilt ${name}.\n</summary>\n` }], "STOP");
    res.end();
}).listen(Number(process.env.FAKE_GEMINI_PORT || 3098), "127.0.0.1");

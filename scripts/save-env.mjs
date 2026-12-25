import fs from "node:fs";

/** Sets one value in .env and leaves every other line as it is. */
export function saveEnv(name, value) {
    const line = `${name}=${value}`;
    const current = fs.readFileSync(".env", "utf8");
    const existing = new RegExp(`^${name}=.*$`, "m");
    fs.writeFileSync(
        ".env",
        existing.test(current) ? current.replace(existing, () => line) : `${current.replace(/\n*$/, "\n")}${line}\n`
    );
}

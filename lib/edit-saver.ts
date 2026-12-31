/**
 * Saves the code someone writes by hand. Saves run one after another: two at once would carry the
 * same version number, and the second would look like a change from another tab.
 */
export type SaveOutcome = "clean" | "saved" | "conflict" | "signed-out" | "failed";

export interface EditTarget<T> {
    /** The newest code on screen. */
    read: () => T | null;
    save: (data: T, version: number) => Promise<{ saved: boolean; version?: number; conflict?: boolean; signedOut?: boolean }>;
}

export class EditSaver<T> {
    private revision = 0;
    private savedRevision = 0;
    private resets = 0;
    private queue: Promise<SaveOutcome> = Promise.resolve("clean");

    /** Starts with the version the project had when it was loaded. */
    constructor(private version: number) {}

    /** The version of the project that this page knows. */
    get knownVersion(): number {
        return this.version;
    }

    /** The server has a newer version than the last save here. */
    setVersion(version: number): void {
        this.version = version;
    }

    get dirty(): boolean {
        return this.revision !== this.savedRevision;
    }

    /** Someone typed. */
    touch(): void {
        this.revision++;
    }

    /** What is on screen came from the server, so there is nothing to save. */
    reset(): void {
        this.savedRevision = this.revision;
        this.resets++;
    }

    /** Resolves once everything typed so far is stored, or can't be. Never rejects. */
    flush(target: EditTarget<T>): Promise<SaveOutcome> {
        this.queue = this.queue.then(() => this.saveAll(target));
        return this.queue;
    }

    private async saveAll({ read, save }: EditTarget<T>): Promise<SaveOutcome> {
        let outcome: SaveOutcome = "clean";
        while (this.dirty) {
            const saving = this.revision;
            const resets = this.resets;
            const data = read();
            if (!data) return outcome;
            const answer = await save(data, this.version).catch(() => null);
            if (!answer?.saved) return answer?.conflict ? "conflict" : answer?.signedOut ? "signed-out" : "failed";
            // A reset while this was on its way brought a newer version from the server.
            if (this.resets !== resets) return "saved";
            this.version = answer.version ?? this.version + 1;
            this.savedRevision = saving;
            outcome = "saved";
        }
        return outcome;
    }
}

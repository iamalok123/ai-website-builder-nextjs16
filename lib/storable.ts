/**
 * Removes the two things Postgres refuses to store in text and JSON: NUL characters and half emoji.
 * One of them anywhere in a chat or a file would make the save of a finished run fail.
 */
export function storable<T>(value: T): T {
    if (typeof value === "string") return value.replaceAll("\0", "").toWellFormed() as T;
    if (Array.isArray(value)) return value.map(storable) as T;
    if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [storable(key), storable(item)])) as T;
    }
    return value;
}

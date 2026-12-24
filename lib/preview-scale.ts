/**
 * Browser device simulators lay out a page from another site at the wrong size when the
 * simulated pixel ratio differs from the real display, which leaves the app in a corner.
 * The preview reports the size it was given; this returns how much larger (or smaller)
 * its frame must be for the app to fill the space. Real phones and normal windows give 1.
 */
export function previewScale(frame: { width: number; height: number }, reported: { width?: unknown; height?: unknown }): number {
    const width = Number(reported.width);
    const height = Number(reported.height);
    if (!(width > 0) || !(height > 0) || !(frame.width > 0) || !(frame.height > 0)) return 1;
    const x = frame.width / width;
    const y = frame.height / height;
    // Both sides must agree. Otherwise the frame is only being resized.
    if (Math.abs(x - y) > x * 0.03 || Math.abs(x - 1) < 0.05) return 1;
    return Math.min(5, Math.max(0.2, Math.round(x * 1000) / 1000));
}

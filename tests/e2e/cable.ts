import http from "node:http";
import type { AddressInfo, Socket } from "node:net";

/** A network line between browser and server that a test can really cut, also in the middle of an answer. */
export async function openCable() {
    const sockets = new Set<Socket>();
    let isCut = false;
    const relay = http.createServer((req, res) => {
        const url = new URL(req.url!);
        const onward = http.request(
            { host: "127.0.0.1", port: url.port, path: url.pathname + url.search, method: req.method, headers: req.headers },
            (answer) => {
                res.writeHead(answer.statusCode!, answer.headers);
                answer.pipe(res);
            }
        );
        onward.on("error", () => res.destroy());
        res.on("close", () => onward.destroy());
        req.pipe(onward);
    });
    relay.on("connection", (socket) => {
        if (isCut) return socket.destroy();
        sockets.add(socket);
        socket.on("close", () => sockets.delete(socket));
        socket.on("error", () => {});
    });
    await new Promise<void>((resolve) => relay.listen(0, "127.0.0.1", resolve));
    return {
        proxy: { server: `http://127.0.0.1:${(relay.address() as AddressInfo).port}` },
        cut() {
            isCut = true;
            for (const socket of sockets) socket.destroy();
        },
        mend() {
            isCut = false;
        },
        close: () => {
            for (const socket of sockets) socket.destroy();
            relay.close();
        },
    };
}

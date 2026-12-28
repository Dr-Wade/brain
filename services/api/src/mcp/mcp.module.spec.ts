import "reflect-metadata";

import { once } from "node:events";
import { createServer, request, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AppConfig } from "../config/app-config.js";
import { McpController, type McpEndpoint } from "./mcp.module.js";

const VERSION = "2026-07-28";

/** What Claude sends to be told when the tools change; it ends by hanging up. */
const listen = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "subscriptions/listen",
    params: {
        notifications: { toolsListChanged: true },
        _meta: {
            "io.modelcontextprotocol/protocolVersion": VERSION,
            "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
            "io.modelcontextprotocol/clientCapabilities": {}
        }
    }
});

describe("McpController when the client hangs up", () => {
    let server: Server | undefined;

    afterEach(() => {
        server?.closeAllConnections();
        server?.close();
    });

    async function serve (handle: (request: Request) => Promise<Response>): Promise<void> {
        const controller = new McpController(
            { handle } as unknown as McpEndpoint,
            { env: { APP_URL: "http://localhost" } } as unknown as AppConfig
        );
        const app = express();
        app.use(express.json());
        app.all("/api/mcp", (req, res) => controller.handle(req, res));
        server = createServer(app).listen(0);
        await once(server, "listening");
    }

    /** Opens a listen stream, reads its first event, and says how to hang up. */
    async function open (): Promise<{ first: string; hangUp: () => void }> {
        const call = request({
            port: (server!.address() as AddressInfo).port,
            path: "/api/mcp",
            method: "POST",
            agent: false,
            headers: {
                "content-type": "application/json",
                "accept": "application/json, text/event-stream",
                "mcp-protocol-version": VERSION,
                "mcp-method": "subscriptions/listen"
            }
        });
        call.on("error", () => {});
        call.end(listen);
        const [response] = await once(call, "response") as [IncomingMessage];
        response.on("error", () => {});
        const [chunk] = await once(response, "data") as [Buffer];
        return { first: chunk.toString(), hangUp: () => call.destroy() };
    }

    it("releases a subscription, so another can take its place", async () => {
        const mcp = createMcpHandler(() => {
            const vault = new McpServer({ name: "test", version: "1" });
            vault.registerTool("noop", {}, () => ({ content: [] }));
            return vault;
        }, { maxSubscriptions: 1 });
        await serve(incoming => mcp.fetch(incoming));

        const one = await open();
        expect(one.first).toContain("notifications/subscriptions/acknowledged");
        expect((await open()).first).toContain("Subscription limit reached");

        one.hangUp();
        await vi.waitFor(async () => {
            const next = await open();
            next.hangUp();
            expect(next.first).toContain("notifications/subscriptions/acknowledged");
        });
    });

    it("aborts the request and cancels a body that does not watch the signal", async () => {
        const cancel = vi.fn();
        let signal: AbortSignal | undefined;
        await serve(incoming => {
            signal = incoming.signal;
            return Promise.resolve(new Response(new ReadableStream({
                start: controller => controller.enqueue(new TextEncoder().encode("data: 1\n\n")),
                cancel
            })));
        });

        const { hangUp } = await open();
        expect(signal?.aborted).toBe(false);
        hangUp();
        await vi.waitFor(() => {
            expect(signal?.aborted).toBe(true);
            expect(cancel).toHaveBeenCalledOnce();
        });
    });
});

import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { baseSchema, parseEnv, REQUIRED_IN_PRODUCTION } from "./app-config.js";

const listed = JSON.parse(readFileSync(new URL("../../../../.github/env-required/api.json", import.meta.url), "utf8")) as string[];

const BASE = { DATABASE_URL: "postgresql://x@localhost/x" };

describe("environment", () => {
    it("defaults APP_URL to the dev client outside production", () => {
        expect(parseEnv(BASE).APP_URL).toBe("http://localhost:4691");
    });

    // A setting that differs between environments has no default in a deploy:
    // a missing one stops the boot, naming it and never a value.
    it("refuses to boot in production without the variables that have no default there", () => {
        const boot = () => parseEnv({ ...BASE, NODE_ENV: "production", DATABASE_URL: "postgresql://value-never-logged@localhost/x" });
        expect(boot).toThrow(/required in production\s*→ at APP_URL[\s\S]*required in production\s*→ at BETTER_AUTH_SECRET/);
        expect(boot).not.toThrow(/value-never-logged/);
        expect(() => parseEnv({ ...BASE, NODE_ENV: "production", APP_URL: "https://app.example.test", BETTER_AUTH_SECRET: "short" })).toThrow(/at least 32/);
        expect(parseEnv({ ...BASE, NODE_ENV: "production", APP_URL: "https://app.example.test", BETTER_AUTH_SECRET: "x".repeat(32) }).APP_URL).toBe("https://app.example.test");
    });

    // The deploy checks these names against the Infisical folder before it
    // writes the env; out of step with the schema, a missing variable would
    // only show as a container that never took over.
    it("lists in .github/env-required/api.json exactly the variables a deploy cannot boot without", () => {
        const withoutDefault = Object.entries(baseSchema.shape).filter(([, field]) => !field.safeParse(undefined).success).map(([name]) => name);
        expect([...listed].sort()).toEqual([...new Set([...withoutDefault, ...REQUIRED_IN_PRODUCTION])].sort());
    });
});

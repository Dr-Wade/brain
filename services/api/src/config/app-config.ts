import { Global, Injectable, Module } from "@nestjs/common";
import { z } from "zod";

// An empty variable means "unset": compose files and orchestrators pass
// `${VAR:-}` through as "", and Zod applies `.default()` only to undefined.
const unsetIfEmpty = <T extends z.ZodType>(schema: T) => z.preprocess(v => (v === "" ? undefined : v), schema);
const optional = unsetIfEmpty(z.string().optional());
const splitUrls = (value: string) => value.split(/[\s,]+/).filter(Boolean);
const isUrl = (value: string) => z.url().safeParse(value).success;

/**
 * Settings that differ between environments: a deploy must set them, so in
 * production they have no default and a missing one stops the boot.
 * Elsewhere (development, tests) APP_URL defaults to the dev client.
 */
export const REQUIRED_IN_PRODUCTION = ["APP_URL", "BETTER_AUTH_SECRET"] as const;

/**
 * The deploy checks Infisical for every variable without a default here, plus
 * REQUIRED_IN_PRODUCTION, before it touches Dokploy:
 * `.github/env-required/api.json`, which app-config.spec.ts keeps equal to this.
 */
export const baseSchema = z.object({
    NODE_ENV: unsetIfEmpty(z.enum(["development", "test", "production"]).default("development")),
    APP_VERSION: unsetIfEmpty(z.string().default("dev")),
    API_PORT: unsetIfEmpty(z.coerce.number().int().positive().default(4690)),
    DATABASE_URL: z.url(),
    // Where users reach the app. The client is served there and /api is routed
    // beside it, so this is better-auth's base URL and its only trusted origin.
    APP_URL: unsetIfEmpty(z.url().optional()),
    BETTER_AUTH_SECRET: optional,
    // Sign-in is GitHub only, and only for the one account named here (its
    // numeric id, which never changes). Unset: nobody can sign in.
    GITHUB_CLIENT_ID: optional,
    GITHUB_CLIENT_SECRET: optional,
    ALLOWED_GITHUB_ID: unsetIfEmpty(z.string().regex(/^\d+$/, "a numeric GitHub user id").optional()),
    // The vault: an Obsidian vault in a GitHub repo, written through the
    // contents API. The token needs Contents read and write on that repo only.
    VAULT_REPO: unsetIfEmpty(z.string().regex(/^[\w.-]+\/[\w.-]+$/, "owner/name").optional()),
    VAULT_BRANCH: unsetIfEmpty(z.string().default("main")),
    VAULT_TOKEN: optional,
    // Inbox file names and capture times are in this zone.
    VAULT_TIMEZONE: unsetIfEmpty(z.string().default("Europe/Paris")),
    // Repos the file_for_atlas tool may open issues on (comma-separated
    // owner/name), and a token with Issues read and write on them.
    ISSUE_REPOS: unsetIfEmpty(z.string().optional()),
    ISSUE_TOKEN: optional,
    // The Brain Telegram bot: its token, the secret Telegram sends back on
    // every webhook call, and the one Telegram user it answers.
    TELEGRAM_BOT_TOKEN: optional,
    TELEGRAM_WEBHOOK_SECRET: unsetIfEmpty(z.string().regex(/^[\w-]{16,256}$/, "16 to 256 of A-Z a-z 0-9 _ -").optional()),
    TELEGRAM_ALLOWED_USER_ID: unsetIfEmpty(z.string().regex(/^\d+$/, "a numeric Telegram user id").optional()),
    // Voice notes: Deepgram, its EU endpoint by default. Unset: kept as audio.
    DEEPGRAM_API_KEY: optional,
    DEEPGRAM_URL: unsetIfEmpty(z.url().default("https://api.eu.deepgram.com")),
    DEEPGRAM_MODEL: unsetIfEmpty(z.string().default("nova-3")),
    // "multi": French and English, switching mid-sentence.
    DEEPGRAM_LANGUAGE: unsetIfEmpty(z.string().default("multi")),
    // The published calendars (ICS links, separated by spaces or commas) that
    // meeting prep notes come from, and when, in VAULT_TIMEZONE, the daily
    // pass runs.
    CALENDAR_ICS_URL: unsetIfEmpty(z.string().refine(value => splitUrls(value).every(isUrl), "one or more URLs, separated by spaces or commas").optional()),
    MEETINGS_RUN_AT: unsetIfEmpty(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:MM").default("07:00")),
    // When, in VAULT_TIMEZONE, the bot sends the day's meetings and to-dos.
    BRIEF_AT: unsetIfEmpty(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:MM").default("08:00")),
    SENTRY_DSN: optional,
    SENTRY_CLIENT_DSN: optional
});

const EnvSchema = baseSchema.superRefine((env, ctx) => {
    if (env.NODE_ENV === "production") {
        for (const name of REQUIRED_IN_PRODUCTION) {
            if (env[name] === undefined) ctx.addIssue({ code: "custom", path: [name], message: "required in production" });
        }
        // Without a secret better-auth signs sessions with a well-known development
        // key, so anyone could forge one. Refuse to start instead.
        if (env.BETTER_AUTH_SECRET && env.BETTER_AUTH_SECRET.length < 32) {
            ctx.addIssue({ code: "custom", path: ["BETTER_AUTH_SECRET"], message: "at least 32 characters in production" });
        }
    }
    // A bot without its webhook secret would accept updates from anyone.
    if (env.TELEGRAM_BOT_TOKEN && !env.TELEGRAM_WEBHOOK_SECRET) {
        ctx.addIssue({ code: "custom", path: ["TELEGRAM_WEBHOOK_SECRET"], message: "required with TELEGRAM_BOT_TOKEN" });
    }
}).transform(env => ({ ...env, APP_URL: env.APP_URL ?? "http://localhost:4691" }));

/** The repos named in ISSUE_REPOS, trimmed, without empties. */
export function issueRepos (env: Pick<Env, "ISSUE_REPOS">): string[] {
    return (env.ISSUE_REPOS ?? "").split(",").map(repo => repo.trim()).filter(Boolean);
}

/** The calendar links in CALENDAR_ICS_URL. */
export function calendarUrls (env: Pick<Env, "CALENDAR_ICS_URL">): string[] {
    return splitUrls(env.CALENDAR_ICS_URL ?? "");
}

export type Env = z.infer<typeof EnvSchema>;

export function parseEnv (source: NodeJS.ProcessEnv): Env {
    const result = EnvSchema.safeParse(source);
    if (!result.success) {
        throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
    }
    return result.data;
}

/**
 * The environment, validated on first use rather than at import or module
 * registration: a test can build any module with `new AppConfig({ ... })`
 * and no environment at all.
 */
@Injectable()
export class AppConfig {
    private parsed?: Env;

    constructor (private readonly source: NodeJS.ProcessEnv = process.env) {}

    get env (): Env {
        this.parsed ??= parseEnv(this.source);
        return this.parsed;
    }
}

@Global()
@Module({
    providers: [{ provide: AppConfig, useFactory: () => new AppConfig() }],
    exports: [AppConfig]
})
export class ConfigModule {}

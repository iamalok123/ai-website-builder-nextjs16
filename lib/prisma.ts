// lib/prisma.ts
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

const globalForPrisma = globalThis as unknown as {
    prisma: PrismaClient | undefined;
};

function createPrismaClient() {
    const parsedMax = Number(process.env.DB_POOL_MAX);
    const isServerlessOrProd =
        Boolean(process.env.VERCEL) ||
        Boolean(process.env.RENDER) ||
        process.env.NODE_ENV === "production";
    const poolMax = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : isServerlessOrProd ? 10 : 10;

    const adapter = new PrismaPg({
        connectionString: process.env.DATABASE_URL!,
        max: poolMax,
        idleTimeoutMillis: 15_000,
        connectionTimeoutMillis: 10_000,
    });
    return new PrismaClient({ adapter });
}

export const db = globalForPrisma.prisma ?? createPrismaClient();

// In Next.js on Node.js (Render), cache on globalThis across all environments
// to prevent multiple PrismaPg connection pools when code chunks are evaluated
globalForPrisma.prisma = db;

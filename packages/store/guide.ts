/**
 * USER MODULE GUIDE: Neon Object Storage, API client, Better Auth on React
 * Reference file: copy each "FILE:" block to its own path. It mixes server and
 * browser code, so don't import or compile it as a single module.
 *
 * Server: npm i express cors multer pg better-auth @aws-sdk/client-s3 @aws-sdk/s3-request-presigner dotenv
 * Client: npm i better-auth
 */

// ============================================================================
// PART 1: AVATARS IN NEON OBJECT STORAGE
// Flow: browser -> Multer (memory) -> bucket; Postgres stores only the object KEY.
// Setup (project must be in a region that supports storage):
//   neon buckets create avatars        (private by default)
//   neon env pull                      (writes the AWS_* variables)
// ============================================================================

// FILE: server/lib/storage.ts
//    import 'dotenv/config';
//    import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
//    import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
//
//    const s3 = new S3Client({
//        region: process.env.AWS_REGION,
//        endpoint: process.env.AWS_ENDPOINT_URL_S3,
//        forcePathStyle: true,                      // Neon only supports path-style
//        requestChecksumCalculation: 'WHEN_REQUIRED',
//        credentials: {
//            accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
//            secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
//        },
//    });
//    const Bucket = 'avatars';
//
//    export const putObject = (Key: string, Body: Buffer, ContentType: string) =>
//        s3.send(new PutObjectCommand({ Bucket, Key, Body, ContentType }));
//
//    export const deleteObject = (Key: string) => s3.send(new DeleteObjectCommand({ Bucket, Key }));
//
//    /** Temporary read link for a private object (1 hour). Never save this in the DB. */
//    export const signedReadUrl = (Key: string) =>
//        getSignedUrl(s3, new GetObjectCommand({ Bucket, Key }), { expiresIn: 3600 });

// FILE: server/lib/upload.ts
/*
    import multer from 'multer';

    export const avatarUpload = multer({
        storage: multer.memoryStorage(),           // no temp files; req.file.buffer
        limits: { fileSize: 2 * 1024 * 1024, files: 1 },
    });
 */
/** Read the file's first bytes: the client-sent mimetype can be faked. */
/*
    export function detectImage(b: Buffer): { ext: string; mime: string } | null {
        if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { ext: 'jpg', mime: 'image/jpeg' };
        if (b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return { ext: 'png', mime: 'image/png' };
        if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
        return null;
    }
 */
// FILE: server/lib/auth.ts
/*
    import { betterAuth } from 'better-auth';
    import { Pool } from 'pg';

    export const db = new Pool({ connectionString: process.env.DATABASE_URL });

    export const auth = betterAuth({
        database: db,                              // your Neon Postgres
        trustedOrigins: ['http://localhost:5173'],
        emailAndPassword: { enabled: true },
        advanced: { database: { generateId: 'uuid' } }, // your users.id is a UUID
        user: {
            // Reuse your "users" table. Better Auth also needs "name" and
            // "email_verified" columns, plus its session/account/verification tables.
            modelName: 'users',
            fields: { image: 'avatar', emailVerified: 'email_verified', createdAt: 'created_at', updatedAt: 'updated_at' },
            additionalFields: {
                first_name: { type: 'string', required: true },
                last_name: { type: 'string', required: true },
            },
        },
    });
 */
// FILE: server/routes/users.ts
/*
    import { Router, type Request, type Response, type NextFunction } from 'express';
    import { randomUUID } from 'node:crypto';
    import { fromNodeHeaders } from 'better-auth/node';
    import { auth, db } from '../lib/auth';
    import { avatarUpload, detectImage } from '../lib/upload';
    import { putObject, deleteObject, signedReadUrl } from '../lib/storage';

    export const users = Router();

    async function requireSession(req: Request, res: Response, next: NextFunction) {
        const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
        if (!session) return void res.status(401).json({ success: false, message: 'Unauthorized', error: 'NO_SESSION' });
        res.locals.userId = session.user.id;       // never take the id from the body
        next();
    }

    async function findUser(id: string) {
        const { rows } = await db.query(
            'SELECT id, email, first_name, last_name, avatar FROM users WHERE id = $1', [id]);
        const user = rows[0];
        // The column holds a key; the client receives a usable URL.
        return { ...user, avatar: user.avatar ? await signedReadUrl(user.avatar) : null };
    }

    users.use(requireSession);

    users.get('/me', async (_req, res) => {
        res.json({ success: true, message: 'OK', data: await findUser(res.locals.userId) });
    });

    users.put('/me', async (req, res) => {
        // "avatar" is deliberately not accepted: a user could point it at someone else's key.
        const { first_name, last_name } = req.body;
        await db.query(
            'UPDATE users SET first_name = $1, last_name = $2, name = $3, updated_at = now() WHERE id = $4',
            [first_name, last_name, `${first_name} ${last_name}`, res.locals.userId]);
        res.json({ success: true, message: 'Updated', data: await findUser(res.locals.userId) });
    });

    users.put('/me/avatar', avatarUpload.single('avatar'), async (req, res) => {
        const type = req.file && detectImage(req.file.buffer);
        if (!req.file || !type) {
            return void res.status(400).json({ success: false, message: 'Send a JPEG, PNG or WebP image', error: 'BAD_FILE' });
        }

        const userId: string = res.locals.userId;
        const { rows } = await db.query('SELECT avatar FROM users WHERE id = $1', [userId]);
        const oldKey: string | null = rows[0]?.avatar ?? null;
        const key = `users/${userId}/${randomUUID()}.${type.ext}`;

        await putObject(key, req.file.buffer, type.mime);                                  // 1. upload
        await db.query('UPDATE users SET avatar = $1, updated_at = now() WHERE id = $2', [key, userId]); // 2. point to it
        if (oldKey) await deleteObject(oldKey).catch(console.error);                       // 3. tidy up

        res.json({ success: true, message: 'Avatar updated', data: await findUser(userId) });
    });
 */
// FILE: server/index.ts
/*
    import express from 'express';               // Express 5 (catches async errors)
    import cors from 'cors';
    import multer from 'multer';
    import { toNodeHandler } from 'better-auth/node';
    import { auth } from './lib/auth';
    import { users } from './routes/users';

    const app = express();
    app.use(cors({ origin: 'http://localhost:5173', credentials: true }));
    app.all('/api/auth/{*any}', toNodeHandler(auth)); // MUST come before express.json()
    app.use(express.json());
    app.use('/api/users', users);
    app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
        if (!(err instanceof multer.MulterError)) return next(err);
        res.status(400).json({ success: false, message: err.message, error: err.code });
    });
    app.listen(8000);
 */
// ============================================================================
// PART 2: ROUTER-STYLE API CLIENT (replaces the five apiX functions)
// Types can't be passed as values, so `get("/users/me", data: UserResponse)` is
// not valid TS. The type goes in <>, and the second argument is the request body.
// No refresh logic: Better Auth uses a session cookie.
// ============================================================================

// FILE: src/api/client.ts
/*
    import { authEvents } from '../utils/authEvent';
    import { requestStats } from '../utils/requestStats';
    import type { ApiResponse } from '../types/api';

    export const BASE_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:8000/api';

    async function request<T>(method: string, route: string, data?: unknown): Promise<T> {
        const url = `${BASE_URL}${route}`;
        const isForm = data instanceof FormData;     // browser sets the multipart boundary
        const start = Date.now();
        let res: Response;

        try {
            res = await fetch(url, {
                method,
                credentials: 'include',              // sends the session cookie
                headers: data === undefined || isForm ? {} : { 'Content-Type': 'application/json' },
                body: data === undefined ? undefined : isForm ? data : JSON.stringify(data),
            });
        } catch (error) {
            requestStats.record(Date.now() - start, false, method, url);
            throw error;
        }
        requestStats.record(Date.now() - start, res.ok, method, url);

        if (res.status === 401) {
            authEvents.emit();
            throw new Error('Your session has expired. Please log in again');
        }

        const json = (await res.json().catch(() => null)) as ApiResponse<T> | null;
        if (!json) throw new Error(`Server error: ${res.status} ${res.statusText}`);
        if (!json.success) throw new Error(json.message);
        return json.data;
    }

    export const client = {
        get: <T>(route: string) => request<T>('GET', route),
        post: <T>(route: string, data?: unknown) => request<T>('POST', route, data),
        put: <T>(route: string, data?: unknown) => request<T>('PUT', route, data),
        patch: <T>(route: string, data?: unknown) => request<T>('PATCH', route, data),
        delete: <T>(route: string, data?: unknown) => request<T>('DELETE', route, data),
    };
 */
// FILE: src/api/users.api.ts
/*
import { client } from './client';
import type { UserResponse } from '../types';

export const usersApi = {
    me: () => client.get<UserResponse>('/users/me'),
    update: (data: Pick<UserResponse, 'first_name' | 'last_name'>) => client.put<UserResponse>('/users/me', data),
    uploadAvatar: (file: File) => {
        const form = new FormData();
        form.append('avatar', file);             // must match upload.single('avatar')
        return client.put<UserResponse>('/users/me/avatar', form);
    },
};
 */
// Password changes now go through authClient.changePassword (Part 3).

// ============================================================================
// PART 3: BETTER AUTH: client, context, provider, hook
// Written with createElement so this stays a .ts file.
// ============================================================================

// FILE: src/auth/auth-client.ts
/*
    import { createAuthClient } from 'better-auth/react';
    import { inferAdditionalFields } from 'better-auth/client/plugins';
    import { BASE_URL } from '../api/client';

    export const authClient = createAuthClient({
        baseURL: new URL(BASE_URL).origin,           // /api/auth is added for you
        plugins: [inferAdditionalFields({
            user: { first_name: { type: 'string' }, last_name: { type: 'string' } },
        })],
    });
 */
// FILE: src/auth/AuthContext.ts
/*
    import { createContext } from 'react';
    import { authClient } from './auth-client';

    export type SessionUser = typeof authClient.$Infer.Session.user;

    export type AuthContextValue = {
        user: SessionUser | null;
        isLoading: boolean;
        signIn: (email: string, password: string) => Promise<void>;
        signUp: (email: string, password: string, first_name: string, last_name: string) => Promise<void>;
        signOut: () => Promise<void>;
    };

    export const AuthContext = createContext<AuthContextValue | null>(null);
 */
// FILE: src/auth/AuthProvider.ts
/*
    import { createElement, useEffect, type ReactNode } from 'react';
    import { authClient } from './auth-client';
    import { AuthContext, type AuthContextValue } from './AuthContext';
    import { authEvents } from '../utils/authEvent';

    // Better Auth returns { error } instead of throwing.
    function check({ error }: { error: { message?: string } | null }) {
        if (error) throw new Error(error.message ?? 'Authentication failed');
    }

    export function AuthProvider({ children }: { children: ReactNode }) {
        const { data, isPending, refetch } = authClient.useSession(); // this is the "initialisation"

        // ASSUMED: authEvents.subscribe(fn) returns an unsubscribe function. Match yours.
        useEffect(() => authEvents.subscribe(() => void refetch()), [refetch]);

        const value: AuthContextValue = {
            user: data?.user ?? null,
            isLoading: isPending,
            signIn: async (email, password) => check(await authClient.signIn.email({ email, password })),
            signUp: async (email, password, first_name, last_name) =>
                check(await authClient.signUp.email({ email, password, first_name, last_name, name: `${first_name} ${last_name}` })),
            signOut: async () => check(await authClient.signOut()),
        };

        return createElement(AuthContext.Provider, { value }, children);
    }
*/

// FILE: src/auth/useAuth.ts
/*
import { useContext } from 'react';
import { AuthContext } from './AuthContext';

export function useAuth() {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
    return ctx;
}
*/
// FILE: src/auth/RequireAuth.ts
/* import { createElement, Fragment, type ReactNode } from 'react';
   import { useAuth } from './useAuth';

   export function RequireAuth({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
    const { user, isLoading } = useAuth();
    if (isLoading) return createElement('p', null, 'Loading…');
    return createElement(Fragment, null, user ? children : fallback);
    }
*/

// In main.tsx:
//   <AuthProvider>
//     <RequireAuth fallback={<LoginPage />}><App /></RequireAuth>
//   </AuthProvider>

/* 
    import { useState } from "react";
    import { authClient } from "../lib/auth-client";

    type Provider = "google" | "github";

    export function SignIn() {
    const [pending, setPending] = useState<Provider | null>(null);
    const [error, setError] = useState<string | null>(
        // Set when the provider sends the user back after a failed attempt
        new URLSearchParams(window.location.search).has("error")
        ? "Sign-in failed. Please try again."
        : null
    );

    async function handleSocial(provider: Provider) {
        setError(null);
        setPending(provider);

        const { error } = await authClient.signIn.social({
        provider,
        callbackURL: `${window.location.origin}/`,
        errorCallbackURL: `${window.location.origin}/sign-in`,
        });

        // On success the browser redirects to the provider, so this code only
        // continues if the request itself failed.
        if (error) {
        setError(error.message ?? "Couldn't start sign-in. Please try again.");
        setPending(null);
        }
    }

    // Button: onClick={() => handleSocial("github")} disabled={pending !== null}
    }
*/
import { betterAuth } from 'better-auth';
import { Pool } from 'pg';
import { ApiError } from '../utils/api_error';

// we'll use one Neon project to make fetching details easier
export const pool = new Pool({ connectionString: process.env.DATABASE_URL as string });

export const CLIENT_URL: string = process.env.CLIENT_URL as string || 'http://localhost:5173';
export const BETTER_AUTH_URL: string = process.env.BETTER_AUTH_URL as string || 'http://localhost:3000';

// for flexibility purposes, users pick their own email provider
// all emails sent from the better auth instance will be sent to this function and displayed on the terminal
async function sendEmailToConsole(to: string, subject: string, text: string) {
    if (process.env.NODE_ENV !== "development") {
        console.warn("please configure a valid email provider");
    }

    console.log({ to, subject, text });
};

// strip away any spaces and remain with the fullname as two separate strings
// better auth uses camelCase for their variables hence break in pattern
function splitName(fullName = "") {
    const [firstName = "", ...rest] = fullName.trim().split(/\s+/);
    return { firstName, lastName: rest.join(" ") };
};

export const auth = betterAuth({
    database: pool,
    baseURL: BETTER_AUTH_URL,
    basePath: "/api/auth",
    trustedOrigins: [CLIENT_URL, "http://localhost:5173"],
    emailVerification: {
        sendOnSignUp: true,
        sendOnSignIn: true,
        autoSignInAfterVerification: true,
        sendVerificationEmail: async ({ user, url }) => {
            void sendEmailToConsole(user.email, "Welcome to Quiet Ledger template: Verfiy your email to proceed", url).catch(console.error);
        }
    },
    socialProviders: {
        google: {
            clientId: process.env.GOOGLE_CLIENT_ID!,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
            mapProfileToUser: (profile) => {
                const { firstName, lastName } = splitName(profile.name);
                return { firstName, lastName };
            }
        },
        github: {
            clientId: process.env.GITHUB_CLIENT_ID!,
            clientSecret: process.env.GITHUB_CLIENT_SECRET!,
            mapProfileToUser: (profile) => {
                const { firstName, lastName } = splitName(profile.name);
                return { firstName, lastName };
            }
        }
    },
    user: {
        modelName: "users",
        fields: {
            emailVerified: "email_verified",
            createdAt: "created_at",
            updatedAt: "updated_at",
            image: "avatar"
        },
        additionalFields: {
            firstName: {
                type: "string",
                fieldName: "first_name",
                required: true
            },
            lastName: {
                type: "string",
                fieldName: "last_name",
                required: false
            },
            theme: {
                type: "string",
                defaultValue: "system",
                input: false
            }
        },
        deleteUser: {
            enabled: true,
            beforeDelete: async (user) => {
                // #TODO: Send a goodbye email and basically delete everything
            }
        },
    },
    advanced: {
        database: {
            generateId: "uuid"
        }
    },
});

const THEMES = ["system", "dark", "light"];

export type Session = typeof auth.$Infer.Session;
export type Theme = (typeof THEMES)[number]
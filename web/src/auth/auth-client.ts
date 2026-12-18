import { BASE_URL } from '../apis/client';
import { createAuthClient } from 'better-auth/react';
import { inferAdditionalFields } from 'better-auth/client/plugins';

export const auth_client = createAuthClient({
    baseURL: new URL(BASE_URL).origin,
    plugins: [inferAdditionalFields({
        user: { first_name: { type: 'string' }, last_name: { type: 'string' } }
    })]
});
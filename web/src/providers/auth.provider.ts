import { auth_client } from '../auth/auth-client';
import { auth_events } from '../utils/auth.event';
import { createElement, useEffect, type ReactNode } from 'react';
import { auth_context, type AuthContextValue } from '../context/auth.context';

function check({ error }: { error: { message?: string } | null }) {
    if (error) throw new Error(error.message ?? "Authentication failed");
};

export function AuthProvider({ children }: { children: ReactNode }) {
    const { data, isPending, refetch } = auth_client.useSession();

    useEffect(() => {
        auth_events.on_expired(() => void refetch());
    }, [refetch]);

    const value: AuthContextValue = {
        user: data?.user ?? null,
        is_loading: isPending,
        sign_in: async (email, password) => check(await auth_client.signIn.email({ email, password })),
        sign_up: async (email, password, first_name, last_name) => check(await auth_client.signUp.email({ email, password, first_name, last_name, name: `${first_name} ${last_name}` })),
        sign_out: async () => check(await auth_client.signOut())
    };

    return createElement(auth_context.Provider, { value }, children);
};
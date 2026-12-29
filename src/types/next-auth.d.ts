// Tipagem dos campos que o callback de sessão (src/lib/auth.ts) adiciona ao usuário.
// Evita "as any" nas telas ao ler session.user.role.
import "next-auth";

declare module "next-auth" {
  interface Session {
    user?: {
      id?: string;
      role?: string;
      name?: string | null;
      email?: string | null;
      image?: string | null;
    };
  }
}

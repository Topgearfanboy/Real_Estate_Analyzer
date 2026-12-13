-- Enable Row Level Security on all application tables.
--
-- The app only ever reaches the database through Prisma, connecting as the
-- `postgres` role, which owns these tables and bypasses RLS. This locks out
-- the `anon` and `authenticated` roles (e.g. anyone holding the project's
-- anon key hitting the Supabase REST/GraphQL API) from reading or writing
-- any rows.
--
-- No policies are added on purpose: this project does not use Supabase Auth
-- (authentication is custom JWT over Next.js API routes), so no PostgREST
-- consumer is legitimate. If direct-from-client access is ever introduced,
-- add permissive policies for `authenticated` scoped by owner at that time.

ALTER TABLE "public"."User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Property" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ContactSubmission" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."_prisma_migrations" ENABLE ROW LEVEL SECURITY;
-- Subasta registrations: authenticated players propose and confirm their own
-- row (RLS already scopes writes to auth.uid() = player_id); service role
-- (edge functions) gets full access.

GRANT SELECT, INSERT, UPDATE, DELETE ON public.subasta_registrations TO authenticated;
GRANT ALL ON public.subasta_registrations TO service_role;

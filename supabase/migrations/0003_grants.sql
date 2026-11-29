-- Explicit grants (API auto-grant was deliberately left off).
-- service_role (edge functions) gets full access; authenticated gets the
-- minimum the client flows need; anon gets nothing.

GRANT SELECT, INSERT, UPDATE ON public.rooms TO authenticated;
GRANT ALL ON public.rooms TO service_role;

GRANT SELECT ON public.players TO authenticated;
GRANT INSERT, DELETE ON public.players TO authenticated;
GRANT ALL ON public.players TO service_role;

GRANT SELECT ON public.hands TO authenticated;
GRANT ALL ON public.hands TO service_role;

GRANT SELECT, INSERT ON public.votes TO authenticated;
GRANT ALL ON public.votes TO service_role;
GRANT DELETE ON public.rooms TO authenticated;

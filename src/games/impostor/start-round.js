// One shared start-round call for the host lobby and the config screen: the
// existing edge function plus friendly Spanish error mapping.
import { supabase } from '../../shared/supabase.js';
import { friendlyRoundError } from './config-rules.js';

/**
 * Ask the start-round edge function to deal a round in this room. Returns the
 * round's started_at on success, or the friendly Spanish hint on failure.
 */
export async function startRound(code) {
  let result;
  try {
    result = await supabase.functions.invoke('start-round', {
      body: { room_code: code },
    });
  } catch (error) {
    result = { data: null, error: error ?? { message: '' } };
  }
  const { data, error } = result ?? {};
  if (error || !data?.ok) {
    return {
      ok: false,
      hint: friendlyRoundError(error?.message ?? data?.error ?? ''),
    };
  }
  return { ok: true, startedAt: data.round?.started_at };
}

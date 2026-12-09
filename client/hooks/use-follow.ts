import { useCallback, useState } from 'react';
import { social } from '../services/social';
import type { Profile } from '../app/interfaces/user';

// Follow / unfollow toggle for a loaded profile. The server responds with the
// refreshed profile, so counts stay authoritative rather than guessed.
export function useFollow(profile: Profile | null, onChange: (updated: Profile) => void) {
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const toggle = useCallback(async () => {
        if (!profile || pending) return;
        setPending(true);
        setError(null);
        try {
            const updated = profile.isFollowing
                ? await social.unfollow(profile.userId)
                : await social.follow(profile.userId);
            onChange(updated);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Something went wrong');
        } finally {
            setPending(false);
        }
    }, [profile, pending, onChange]);

    return { toggle, pending, error };
}

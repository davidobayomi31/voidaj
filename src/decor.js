// The decorative badges that can sit beside a name. The ids are checked on
// the server (DECOR in server/plans.js). Pictures, never ticks or seals, so
// none can be taken for a verification.
export const DECOR = [
  { id: 'fire', mark: '🔥', label: 'Fire' }, { id: 'sparkles', mark: '✨', label: 'Sparkles' }, { id: 'heart', mark: '💜', label: 'Heart' },
  { id: 'flower', mark: '🌺', label: 'Flower' }, { id: 'rocket', mark: '🚀', label: 'Rocket' }, { id: 'music', mark: '🎧', label: 'Music' },
  { id: 'art', mark: '🎨', label: 'Art' }, { id: 'football', mark: '⚽', label: 'Football' }, { id: 'earth', mark: '🌍', label: 'Africa' }, { id: 'palm', mark: '🌴', label: 'Palm' },
]
export const decorOf = (id) => DECOR.find((d) => d.id === id)

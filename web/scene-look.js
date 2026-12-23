// Как в песочнице выглядят реакции, состояния и руны: цвета и подписи, общие для частей сцены (scene-*.js).

/** Цвет вспышки реакции по её fx. */
export const FX_COLOR = {
  'fire-spread': 0xff7a2a, 'steam-cloud': 0xf0f4f8, 'flash-burst': 0xffe680, 'glow-drip': 0xff4a1a,
  'ice-crust': 0xd8f4ff, 'frost-crack': 0x9fe0ff, 'arc-field': 0xb48cff, 'chain-arc': 0xc9a7ff,
  'dust-swirl': 0xd9c08a, 'vines': 0x4fc05a, 'light-motes': 0xfff2a8, 'rubble': 0x8a6a4a,
  'prism-flare': 0xff9ad5, 'lens-beam': 0x8af0ff,
};

export const WEAK_COLOR = '#b8a6ff';

// Подписи временных состояний (метки, которые добавляют реакции).
export const STATE_NAMES = {
  burning: '🔥 горит', obscured: 'в пару', molten: 'раскалён', stuck: '❄ вмёрз', slippery: 'скользко',
  stunned: '⚡ оглушён', blinded: 'ослеплён', rooted: 'опутан', knocked_down: 'сбит с ног',
  slowed: 'замедлен', hasted: 'ускорен', shielded: '🛡 щит', charmed: '✦ за вас', timestopped: '⏸ время стоит', poisoned: '☠ отравлен', antimagic: '⊘ антимагия',
};

export const CAT_COLOR = {
  energy: '#ff7a45', object: '#9fb3c8', form: '#7fb8ff', amplifier: '#4fd1c5',
  action: '#d58cff', condition: '#ff8fb1', target: '#f0b85a',
};

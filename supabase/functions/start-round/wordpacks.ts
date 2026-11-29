import { CHARACTER_WORDS } from './characters.ts';

/**
 * Server-side word packs. Manual categories plus the generated franchise
 * character packs (scripts/sync-character-packs.mjs), so deals stay offline.
 */
const MANUAL: Record<string, string[]> = {
  animales: ['Perro', 'Gato', 'Elefante', 'Jirafa', 'Delfín', 'Águila', 'Serpiente', 'Tortuga', 'Tiburón', 'Lobo'],
  comida: ['Tacos', 'Pizza', 'Sushi', 'Tamales', 'Hamburguesa', 'Pozole', 'Ceviche', 'Ramén', 'Pasta', 'Quesadilla'],
  lugares: ['Playa', 'Cine', 'Zoológico', 'Museo', 'Estadio', 'Bosque', 'Hospital', 'Escuela', 'Mercado', 'Aeropuerto'],
  deportes: ['Fútbol', 'Boxeo', 'Natación', 'Tenis', 'Básquet', 'Ciclismo', 'Golf', 'Lucha libre', 'Ajedrez', 'Voleibol'],
};

export const CATEGORIES: Record<string, string[]> = { ...MANUAL, ...CHARACTER_WORDS };

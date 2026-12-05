// Spanish (Latin America) names for characters the APIs return in English.
// Anything not listed keeps its original name (many are proper names that are
// the same in Spanish). The sync script applies this after every download.
export const NAMES_ES = {
  // Disney
  'Donald Duck': 'Pato Donald',
  Belle: 'Bella',
  Cinderella: 'Cenicienta',
  Beast: 'La Bestia',
  Elena: 'Elena de Ávalor',
  'Evil Queen': 'La Reina Malvada',
  Aladdin: 'Aladdín',
  'Captain Hook': 'Capitán Garfio',
  'Daisy Duck': 'Daisy',
  'Fa Mulan': 'Mulán',
  'Hector Barbossa': 'Héctor Barbossa',
  Alice: 'Alicia',
  'Cruella De Vil': 'Cruella de Vil',
  'King Candy': 'Rey Candy',
  'Chip and Dale': 'Chip y Dale',
  'Clarabelle Cow': 'Clarabella',
  // Pixar
  'Lightning McQueen': 'Rayo McQueen',
  'Tow Mater': 'Mate',
  'Buddy Pine': 'Síndrome',
  Joy: 'Alegría',
  Merida: 'Mérida',
  Omnidroids: 'Omnidroides',
  'Héctor Rivera': 'Héctor',
  Sadness: 'Tristeza',
  Disgust: 'Desagrado',
  Sarge: 'Sargento',
  Tractors: 'Tractores',
  // Bob Esponja
  'Patrick Star': 'Patricio Estrella',
  'SpongeBob SquarePants': 'Bob Esponja',
  'Squidward Tentacles': 'Calamardo Tentáculos',
  'Pearl Krabs': 'Perla Krabs',
  'Eugene H. Krabs': 'Don Cangrejo',
  'Mrs. Puff': 'Señora Puff',
  'Sheldon J. Plankton': 'Plankton',
  'Karen Plankton': 'Karen',
  'Sandy Cheeks': 'Arenita Mejillas',
  'Gary the Snail': 'Gary el Caracol',
  // Dragon Ball
  'Master Roshi': 'Maestro Roshi',
  'Mr. Satan': 'Mr. Satán',
  'Grand Priest': 'Gran Sacerdote',
};

export const toSpanish = (name) => NAMES_ES[name] ?? name;

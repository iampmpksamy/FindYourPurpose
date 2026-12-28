const test   = require('node:test');
const assert = require('node:assert');
const isRude = require('../server/game/WordFilter');

test('rude words are caught, also when disguised', () => {
  for (const text of [
    'what the fuck', 'FUCKING hell', 'fuuuuck', 'f u c k you', 'f.u.c.k', 'sh1t', 'shiiiit', 'b!tch', '@sshole', 'you are a B1TCH.', 'ｆｕｃｋ', 'fu\u200Bck',
    'dei punda', 'thevidiya', 'Ommala', 'புண்டை', 'தேவிடியா பையா', 'go kill yourself', 'செத்துப் போ',
  ]) assert.equal(isRude(text), true, text);
});

test('ordinary words are left alone', () => {
  for (const text of [
    'As I class this, pass the grass', 'Scunthorpe and Essex', 'I assume the assassin has passion', 'shiitake mushrooms', 'a cocktail in Dickens style', 'grape and drapes',
    'a b c d', 'I am a cat', 'it is 5 to 7', 'cumin and cucumber', 'the therapist helped', 'My hope: go on. Die Blume.', 'I didn\'t kill the mood, enjoy yourself',
    'நீங்கள் தனியாக இல்லை', 'ஒத்த கருத்து', 'கூதிர் காலம்', 'மயில் தோகை', 'அவர் செத்துப் போனார் என்று நினைத்தேன்', 'neenga nalla irukkeenga', 'vanakkam nanba',
  ]) assert.equal(isRude(text), false, text);
});

test('nothing the characters say would be refused', () => {
  const fs = require('fs'), path = require('path');
  const texts = JSON.stringify(require('../server/data/i18n/ta.json')) + fs.readdirSync(path.join(__dirname, '../server/data/dialogues')).map(f => fs.readFileSync(path.join(__dirname, '../server/data/dialogues', f), 'utf8')).join();
  for (const line of texts.match(/"[^"]{3,}"/g)) assert.equal(isRude(line), false, line);
});

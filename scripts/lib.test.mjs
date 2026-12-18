import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCsv,
  parseRating,
  parseDate,
  parseRuntime,
  classifyMedium,
  countryCode,
  canonicalGenre,
  pickPoster,
  venueName,
  earlierCandidates,
  parseLetterboxdRating,
  isLatin,
  findCredit,
  latinAlias,
  unifyNames
} from './lib.mjs';
import config from '../config.json' with { type: 'json' };

test('csv with quotes and commas', () => {
  const r = parseCsv('a,b\n"x, y","say ""hi"""\n');
  assert.deepEqual(r, [{ a: 'x, y', b: 'say "hi"' }]);
});
test('ratings', () => {
  assert.equal(parseRating('***°'), 3.5);
  assert.equal(parseRating('*****'), 5);
  assert.equal(parseRating('°'), 0.5);
  assert.equal(parseRating(''), null);
});
test('dates', () => {
  assert.equal(parseDate('2026-03-04'), '2026-03-04');
  assert.equal(parseDate('04/03/2026'), '2026-03-04');
  assert.equal(parseDate('4.3.2026'), '2026-03-04');
  assert.equal(parseDate('nope'), null);
});
test('runtime', () => {
  assert.equal(parseRuntime('142'), 142);
  assert.equal(parseRuntime('2h22'), 142);
});
test('medium', () => {
  assert.equal(classifyMedium('Netflix', config), 'streaming');
  assert.equal(classifyMedium('myCanal – Location', config), 'streaming');
  assert.equal(classifyMedium('Rip blu-ray', config), 'physical');
  assert.equal(classifyMedium('Cinéma Prince Charles', config), 'cinema');
  assert.equal(classifyMedium('', config), 'streaming');
  assert.equal(venueName('Cinéma Prince Charles', 'cinema', config), 'Prince Charles Cinema');
  assert.equal(venueName('Cinéma Ciné Lumière', 'cinema', config), 'Ciné Lumière');
  assert.equal(venueName('Cinema Odeon Greenwich', 'cinema', config), 'Odeon Greenwich');
  assert.equal(venueName('myCanal – Ciné+ OCS', 'streaming', config), 'myCanal');
  assert.equal(venueName('Sooner (Prime Video)', 'streaming', config), 'Sooner');
});
test('countries & genres', () => {
  assert.equal(countryCode('United States of America'), 'US');
  assert.equal(countryCode('France'), 'FR');
  assert.equal(countryCode('Corée du Sud'), 'KR');
  assert.equal(countryCode('Allemagne'), 'DE');
  assert.equal(canonicalGenre('Comédie'), 'Comedy');
  assert.equal(canonicalGenre('Science-Fiction'), 'Science Fiction');
});
test('posters: English on the English page when there is one; on the French page, the original or French one', () => {
  const images = {
    posters: [
      { iso_639_1: 'en', file_path: '/en.jpg', vote_average: 5 },
      { iso_639_1: 'fr', file_path: '/fr.jpg', vote_average: 5 },
      { iso_639_1: 'ko', file_path: '/ko.jpg', vote_average: 9 }
    ]
  };
  const noEnglish = { posters: images.posters.filter((p) => p.iso_639_1 !== 'en') };
  // English page: English whenever it exists, whatever the film's language
  assert.equal(pickPoster(images, 'fr', 'en', '/d.jpg'), '/en.jpg');
  assert.equal(pickPoster(images, 'ko', 'en', '/d.jpg'), '/en.jpg');
  assert.equal(pickPoster(images, 'ko', 'en', '/d.jpg', 'always-original'), '/en.jpg');
  // ...otherwise the original language, then French
  assert.equal(pickPoster(noEnglish, 'ko', 'en', '/d.jpg'), '/ko.jpg');
  assert.equal(pickPoster(noEnglish, 'fr', 'en', '/d.jpg'), '/fr.jpg');
  // French page: English and French films keep their original poster, the others get the French one
  assert.equal(pickPoster(images, 'fr', 'fr', '/d.jpg'), '/fr.jpg');
  assert.equal(pickPoster(images, 'en', 'fr', '/d.jpg'), '/en.jpg');
  assert.equal(pickPoster(images, 'ko', 'fr', '/d.jpg'), '/fr.jpg');
  assert.equal(pickPoster(images, 'ko', 'fr', '/d.jpg', 'always-original'), '/ko.jpg');
  // nothing in any of these languages: TMDb's default poster
  assert.equal(pickPoster({ posters: [] }, 'ja', 'fr', '/d.jpg'), '/d.jpg');
});

test('debut candidates skip the film itself, undated, TV and later credits', () => {
  const credits = [
    { id: 1, date: '2020-01-01', tv: false },
    { id: 2, date: '2015-01-01', tv: false },
    { id: 3, date: '2012-01-01', tv: true },
    { id: 4, date: '', tv: false },
    { id: 5, date: '2021-01-01', tv: false },
    { id: 6, date: '2010-01-01', tv: false }
  ];
  assert.deepEqual(earlierCandidates(1, '2020-01-01', credits), [2, 6]);
  assert.deepEqual(earlierCandidates(1, null, credits), []);
});
test('letterboxd rating: meta tag, then CDATA JSON-LD', () => {
  const meta =
    '<meta name="twitter:label2" content="Average rating" />\n<meta name="twitter:data2" content="3.91 out of 5" />';
  assert.deepEqual(parseLetterboxdRating(meta), { rating: 3.91, count: null });
  const ld =
    '<script type="application/ld+json">\n/* <![CDATA[ */\n{"@type":"Movie","aggregateRating":{"@type":"AggregateRating","ratingValue":4.27,"ratingCount":152340,"bestRating":5}}\n/* ]]> */\n</script>';
  assert.deepEqual(parseLetterboxdRating(ld), { rating: 4.27, count: 152340 });
  assert.deepEqual(parseLetterboxdRating(meta + ld), { rating: 3.91, count: 152340 }); // meta wins
  assert.deepEqual(parseLetterboxdRating('<meta content="3,5 out of 5" name="twitter:data2">'), {
    rating: 3.5,
    count: null
  });
  assert.deepEqual(parseLetterboxdRating('<html>unrated</html>'), { rating: null, count: null });
});

test('film identity: rewatches and cross-year duplicates share a key; different films never merge', async () => {
  const { assignFilmKeys } = await import('../src/lib/film-keys.js');
  const films = [
    { title: 'Amélie', filmYear: 2001, tmdbId: 194 }, // 0
    { title: 'Amélie', filmYear: 2001, tmdbId: 194 }, // 1: rewatch, same ids
    { title: 'Le Fabuleux Destin d’Amélie Poulain', filmYear: 2001, tmdbId: 194 }, // 2: other title, same tmdb id
    { title: 'La Haine', filmYear: 1995, tmdbId: null, imdbId: 'tt0113247' }, // 3: only an IMDb id
    { title: 'La Haine', filmYear: 1995, tmdbId: 406 }, // 4: same film, resolved later, matched by title + year
    { title: 'Dune', filmYear: 1984, tmdbId: 841 }, // 5
    { title: 'Dune', filmYear: 1984, tmdbId: 999 }, // 6: same name and year but a different TMDb id: not the same film
    { title: 'Café', filmYear: 2020, tmdbId: null }, // 7
    { title: 'Cafe', filmYear: 2020, tmdbId: null } // 8: accents and case don't matter without ids
  ];
  const n = assignFilmKeys(films);
  const k = films.map((f) => f.film);
  assert.equal(k[0], k[1]);
  assert.equal(k[0], k[2]);
  assert.equal(k[3], k[4]);
  assert.notEqual(k[5], k[6]);
  assert.equal(k[7], k[8]);
  assert.equal(n, 5);
});

test('unique() keeps the latest viewing, preferring one that has a rating', async () => {
  const { unique, summarise } = await import('../src/lib/stats.js');
  const v = (film, date, rating, extra = {}) => ({
    film,
    date,
    rating,
    runtime: 100,
    mediumType: 'cinema',
    ...extra
  });
  const films = [
    v('a', '2024-01-01', 3),
    v('a', '2025-01-01', null),
    v('b', '2025-02-01', 4),
    v('a', '2026-01-01', 5, { rewatch: true })
  ];
  const u = unique(films);
  assert.equal(u.length, 2);
  assert.equal(u.find((f) => f.film === 'a').date, '2026-01-01');
  assert.equal(unique(films.slice(0, 2)).find((f) => f.film === 'a').rating, 3); // an unrated later viewing doesn't erase the rating
  const s = summarise(films);
  assert.equal(s.total.count, 4); // viewings
  assert.equal(s.films, 2); // distinct films
  assert.equal(s.avgRating, 4.5); // (5 + 4) / 2, per film
  assert.equal(s.total.minutes, 400); // time counts every viewing
});

test('latin names', () => {
  assert.equal(isLatin('Éric Elmosnino'), true);
  assert.equal(isLatin('Auliʻi Cravalho'), true);
  assert.equal(isLatin('章子怡'), false);
  assert.equal(isLatin('Александр Годунов'), false);
});
test('credit lookup by native or latin name', () => {
  const credits = [{ id: 1, name: 'Zhang Ziyi', original_name: '章子怡' }];
  assert.equal(findCredit('章子怡', credits).name, 'Zhang Ziyi');
  assert.equal(findCredit('zhang ziyi', credits).id, 1);
  assert.equal(findCredit('Nobody', credits), null);
});
test('latin alias', () => {
  assert.equal(
    latinAlias({ name: '章子怡', also_known_as: ['ਜ਼ਾਂਗ', 'Zhang Zi-Yi'] }),
    'Zhang Zi-Yi'
  );
  assert.equal(latinAlias({ name: 'Chiaki Kuriyama', also_known_as: [] }), 'Chiaki Kuriyama');
  assert.equal(latinAlias({ name: '栗山千明' }), null);
});
test('one spelling per person, whatever the capitalisation', () => {
  const films = [
    { directors: ['Park Chan-wook'], actors: ['Song Kang-ho'] },
    { directors: ['Park Chan-Wook'], actors: ['Song Kang-ho'] },
    { directors: ['Park Chan-Wook'], actors: [] },
    { directors: ['Ang Lee'], actors: ['Tony Leung Chiu-Wai', 'Tony Leung Chiu-wai'] }
  ];
  // the most frequent spelling wins...
  const renamed = unifyNames(films);
  assert.deepEqual(
    [...renamed],
    [
      ['Park Chan-wook', 'Park Chan-Wook'],
      ['Tony Leung Chiu-wai', 'Tony Leung Chiu-Wai']
    ]
  );
  assert.deepEqual(films[0].directors, ['Park Chan-Wook']);
  // ...a film that lists both spellings counts the person once
  assert.deepEqual(films[3].actors, ['Tony Leung Chiu-Wai']);
  // ...unless TMDb's spelling says otherwise
  const more = [
    { directors: ['Park Chan-wook'], actors: [] },
    { directors: ['Park Chan-Wook'], actors: [] },
    { directors: ['Park Chan-Wook'], actors: [] }
  ];
  unifyNames(more, new Set(['Park Chan-wook']));
  assert.deepEqual(
    more.map((f) => f.directors[0]),
    Array(3).fill('Park Chan-wook')
  );
});

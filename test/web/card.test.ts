// What the text read from a business card becomes. Card texts here are invented; none is a real person's card.
import { test, expect } from 'vitest'
import { cardPhone, parseBusinessCard } from '../../web/src/card.js'
const read = (lines: string[]) => parseBusinessCard(lines.join('\n'))

test('the demo sample card still reads as before', () => {
  const r = read(['Teni Adebayo', 'Partnerships Director', 'Amara Creative Studios', '+234 800 000 0147', 'teni@amara.example', 'www.amara.example', 'Lagos, Nigeria'])
  expect(r.values).toMatchObject({ name: 'Teni Adebayo', role: 'Partnerships Director', org: 'Amara Creative Studios', phone: '+2348000000147', email: 'teni@amara.example', website: 'www.amara.example', city: 'Lagos' })
})
test('a local Nigerian mobile number gains the country code', () => {
  expect(cardPhone('0803 981 2708')).toBe('+2348039812708'); expect(cardPhone('+234 (0) 803 981 2708')).toBe('+2348039812708')
})

// Patch 2A.1: the name is chosen on evidence, and left empty when there is none.
test('a business card with no person on it gets no name; the heading words are never offered as one', () => {
  const r = read(['” sa', '& _KANO STAR', 'ZARAPARTNERS', '*Dollar * Pound *Euro *Cfa *Riyal', 'Bureau De Change', 'OFFICE ADDRESS', 'ADEOLA ODEKU STREET, 08030000101', 'Opp. Central Hotel', 'Wuse Zone 4, Abuja', '09040000102'])
  expect(r.values.name).toBe(''); expect(r.noName).toBe(true)
  expect(r.nameChoices).not.toContain('Bureau De Change'); expect(r.nameChoices.join(' ')).not.toMatch(/Dollar|ADDRESS|Hotel|sa\b/)
  expect(r.values.org).toBe('ZARAPARTNERS')
  expect(r.phones).toEqual(['+2348030000101', '+2349040000102']); expect(r.values.phone).toBe('+2348030000101')
  expect(r.values.address).toBe('ADEOLA ODEKU STREET, Opp. Central Hotel, Wuse Zone 4, Abuja'); expect(r.values.city).toBe('Abuja')
})
test('a title marks the name, and trailing qualifications are dropped', () => {
  const r = read(['Sterling Wave Logistics Ltd', 'Engr. Musa A. Bello, FNSE', 'Managing Director', '0803 000 0103', 'Plot 12, Aminu Kano Crescent, Wuse 2, Abuja'])
  expect(r.values).toMatchObject({ name: 'Engr. Musa A. Bello', role: 'Managing Director', org: 'Sterling Wave Logistics Ltd', phone: '+2348030000103' }); expect(r.noName).toBe(false)
  expect(read(['Chief Emeka Obi', 'Obi Motors', '08030000107']).values).toMatchObject({ name: 'Chief Emeka Obi', org: 'Obi Motors' })
  expect(read(['Dr (Mrs) Amaka Nwosu', 'Consultant Paediatrician', 'Lifeline Hospital']).values).toMatchObject({ name: 'Dr (Mrs) Amaka Nwosu', role: 'Consultant Paediatrician' })
  expect(read(['Alhaji Sani Danladi', 'Danladi & Sons', '08030000108']).values.name).toBe('Alhaji Sani Danladi')
})
test('the line above the job title is the name, not a slogan that happens to be words', () => {
  const r = read(['Bright Path Academy', 'Excellence in every child', 'Ngozi Okafor', 'Head of Admissions', '08030000104'])
  expect(r.values).toMatchObject({ name: 'Ngozi Okafor', role: 'Head of Admissions', org: 'Bright Path Academy' })
  expect(read(['Dependable Power Solutions', 'Your comfort our priority', 'info@dps.example']).values.name).toBe('')
})
test('a name and job title printed on one line are separated', () => {
  expect(read(['Chinedu Eze - Chief Executive Officer', 'Eze Farms Limited', 'chinedu@ezefarms.example']).values).toMatchObject({ name: 'Chinedu Eze', role: 'Chief Executive Officer', org: 'Eze Farms Limited' })
  expect(read(['Halima Yusuf, Programme Manager', 'Northern Relief Foundation']).values).toMatchObject({ name: 'Halima Yusuf', role: 'Programme Manager' })
  expect(read(['Head, Admissions', 'Bright Path Academy']).values.name).toBe('') // "Head" is a job word, not a person
})
test('a familiar given name or surname is enough, in capitals too; the email address confirms an initial', () => {
  expect(read(['GREENFIELD AGRO ALLIED', 'FATIMA ABUBAKAR', 'Sales', '08030000105']).values).toMatchObject({ name: 'FATIMA ABUBAKAR', org: 'GREENFIELD AGRO ALLIED' })
  expect(read(['K. Adeyinka', 'Nimbus Labs', 'k.adeyinka@nimbus.example']).values).toMatchObject({ name: 'K. Adeyinka', org: 'Nimbus Labs' })
})
test('with nothing to go on, the name is left empty and the likely lines are offered instead of guessed', () => {
  const r = read(['Zed Quo', 'Northgate Supplies', '08030000106'])
  expect(r.values.name).toBe(''); expect(r.noName).toBe(true); expect(r.nameChoices).toEqual(['Zed Quo']); expect(r.values.org).toBe('Northgate Supplies')
})
test('a typed "Name:" line is always taken, and landmarks and address labels go to the address', () => {
  expect(read(['Name: Zed Quo', 'Company: Northgate']).values).toMatchObject({ name: 'Zed Quo', org: 'Northgate' })
  const r = read(['Tunde Bakare', 'Bakare Stores', 'Head Office:', 'Shop 14, Garki Market', 'Beside First Bank', 'Area 11, Abuja'])
  expect(r.values.address).toBe('Shop 14, Garki Market, Beside First Bank, Area 11, Abuja'); expect(r.values.name).toBe('Tunde Bakare'); expect(r.values.org).toBe('Bakare Stores')
})
test('ranks with "(Rtd)", a surname that is also a city, and "SURNAME, Given" are all read as names', () => {
  expect(read(['Maj Gen Sani Bello (Rtd)', 'Chairman', 'Bello Farms']).values).toMatchObject({ name: 'Maj Gen Sani Bello', role: 'Chairman' })
  const kano = read(['Aminu Kano', 'Regional Manager', 'Sahel Foods', 'Kaduna'])
  expect(kano.values).toMatchObject({ name: 'Aminu Kano', role: 'Regional Manager', city: 'Kaduna' })
  expect(read(['OKAFOR, Ngozi C.', 'Legal Adviser', 'Okafor & Co']).values.name).toBe('OKAFOR, Ngozi C') // as printed, less the final full stop
})
test('a card with only contact details offers no name at all', () => {
  const r = read(['Tel: 0803 000 0109', 'info@northgate.example', 'www.northgate.example', 'Lagos, Nigeria'])
  expect(r.values.name).toBe(''); expect(r.nameChoices).toEqual([]); expect(r.noName).toBe(true)
})
// Found while building release 2B: a street named after a city gave the wrong city.
test('a city inside a street name is not the city: the city is the one the address ends on', () => {
  expect(read(['Engr. Musa A. Bello', 'Managing Director', 'Plot 12, Aminu Kano Crescent, Abuja']).values).toMatchObject({ city: 'Abuja', address: 'Plot 12, Aminu Kano Crescent, Abuja' })
  expect(read(['Ada Obi', 'Director', '14 Lagos Street, Ebute Metta, Lagos']).values.city).toBe('Lagos')
  expect(read(['Ada Obi', 'Director', '3 Kano Road, Kaduna']).values.city).toBe('Kaduna')
  expect(read(['Ada Obi', 'Director', '22 Aminu Kano Crescent, Wuse 2']).values.city).toBe('') // no city printed: none is guessed
  expect(read(['Ada Obi', 'Director', '12 Marina Road, Lagos']).values.city).toBe('Lagos')
})
// From a founder's live test on 24 December: a hard-to-read card produced scraps, and the scraps were offered as names.
test('scraps of misread print are never offered as a name, and are trimmed off the organisation and the address', () => {
  const r = read(['Rr ae Se', 'e. j reet', 'NORTHGATE PARTNERS LIMITED tl', '0803 000 0111', 'Opp. Central Hotel Gate, ( =, Wuse Zone 4, Abuja'])
  expect(r.values.name).toBe(''); expect(r.noName).toBe(true); expect(r.nameChoices).toEqual([])
  expect(r.values.org).toBe('NORTHGATE PARTNERS LIMITED')
  expect(r.values.address).toBe('Opp. Central Hotel Gate, Wuse Zone 4, Abuja'); expect(r.values.city).toBe('Abuja')
})
test('a plausible line is still offered when there is no evidence to choose it, and brackets with words in them stay', () => {
  const r = read(['Zubairu Dantata', 'Northgate Stores', '0803 000 0112'])
  expect(r.nameChoices).toContain('Zubairu Dantata')
  expect(read(['Ada Obi', 'Director', 'No. 1 Marina Street (Annex), Maitama - Abuja']).values.address).toBe('No. 1 Marina Street (Annex), Maitama - Abuja')
})
// From the photo of the same card, sent later: stray letters were left on the end of the address.
test('a stray letter or two read off the edge of a card is not kept as part of the address', () => {
  const r = read(['NORTHGATE PARTNERS LIMITED', 'OFFICE ADDRESS:', 'No. 1 Marina Street,', 'Opp. Central Hotel Gate, fe', 'Wuse Zone 4, Abuja, J'])
  expect(r.values.address).toBe('No. 1 Marina Street, Opp. Central Hotel Gate, Wuse Zone 4, Abuja')
  expect(read(['Ada Obi', 'Director', '12 Adeola Odeku Street, VI, Lagos']).values.address).toBe('12 Adeola Odeku Street, VI, Lagos') // a real two-letter place name stays
})

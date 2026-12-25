// Turning the text read from a business card into draft fields. Pure functions: no screen, no network.
// Moved out of the screens in patch 2A.1 so the rules can be tested line by line. Fixed rules only; no model.
const unique = a => [...new Set(a)], clean = x => String(x || '').trim()
const norm = s => clean(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

// A plain email address: a name, one @, a host with a dot. Nothing a mail link would read as more than an address
// (no ?, &, #, %, comma, slash or space), so a link made from it cannot carry a hidden copy, subject or body.
export const PLAIN_EMAIL=/^[a-z0-9][a-z0-9._+'-]*@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i
/** The mail link for an address, or '' when it is not a plain address. */
export const mailLink=v=>typeof v==='string'&&v.length<=160&&PLAIN_EMAIL.test(v)?'mailto:'+v:''
export function cardPhone(s){
 let v=String(s||'').trim().replace(/^(\+\d{1,3})\s*\(0\)/,'$1').replace(/[\s().‐‑–—-]/g,'').replace(/^00/,'+')
 if(/^0[789]\d{9}$/.test(v))return '+234'+v.slice(1)
 if(/^\+?2340?[789]\d{9}$/.test(v))return '+234'+v.replace(/^\+?2340?/,'')
 return v
}

const cityNames = /\b(Abuja|Lagos|Port Harcourt|Benin City|Ikeja|Gwagwalada|Ibadan|Warri|Calabar|Uyo|Asaba|Abeokuta|Jos|Enugu|Awka|Yola|Kano|Maiduguri|Osogbo|Owerri|Onitsha|Akure|Kaduna|Ilorin|Lekki|Nairobi|Accra|Kigali|Dakar|London|Paris|Cape Town|Johannesburg|Dubai|New York|Los Angeles|Toronto|Boston|San Francisco|Manchester|Chicago|Houston|Washington|Birmingham|Los Angeles|Cairo|Beijing|Munich|Berlin|Madrid|New Delhi|Mumbai|Sydney|Singapore|Johannesburg|Kumasi|Ibadan|Dublin|Ottawa|Katsina|Zaria|Bauchi|Osogbo|Abakaliki|Lokoja|Makurdi|Minna|Umuahia|Sokoto|Jalingo)\b/i
// The city a line names: the last one that is not part of a street's name (Aminu Kano Crescent, Lagos Street).
const STREET_AFTER = /^\s+(?:street|st\b\.?|road|rd\b\.?|avenue|ave\b\.?|crescent|cres\b\.?|close|way|drive|lane|boulevard|expressway|express|highway|bypass)\b/i
function cityIn(x) {
  let found = ''
  for (const m of String(x).matchAll(new RegExp(cityNames.source, 'gi'))) if (!STREET_AFTER.test(x.slice(m.index + m[0].length))) found = m[0]
  return found
}
const roles = /\b(founder|cofounder|manager|director|ceo|vp|evp|svp|ed|md|cmo|cfo|cio|cto|coo|cso|chief|lead|specialist|president|analyst|consultant|partner|adviser|advisor|coordinator|designer|architect|head|developer|engineer|producer|officer|representative|chair(?:man|woman|person)?|secretary|executive|ambassador|researcher|editor|professor|principal|supervisor|attorney|strategist|commissioner|marketer|filmmaker|photographer|lawyer)\b/i
const orgs = /\b(limited|ltd|group|llc|studios?|ventures|plc|inc|bank|university|school|academy|global|foundation|associates|agency|communications|company|consulting|partners|consultants|holdings|incorporated|designs|collective|technolog(?:ies|y)|tech|industry|industries|capital|labs?|services|solutions|enterprises|corporation|corp|initiative|systems|media|international|networks?|institute|hotels?|hospital|logistics|ngos?|ministry)\b/i
const streets = /\b(ave(?:nue)?|street|st\.|rd\.?|road|highway|plot|block|district|boulevard|suite|drive|close|crescent|plaza|lane|p\.?o\.?\s?box|floor|way|building|parkway|p\.?m\.?b\.?|tower|estate|layout|island|expressway|zone|phase|area|junction|quarters|g\.?r\.?a\.?|shop|complex|mall|market|house|km|bypass|roundabout|secretariat)\b/i
// One printed word that ends in an organisation word, as headings in capitals often run together: ZARAPARTNERS.
const FUSED = /^\p{L}{3,}(?:partners|limited|ventures|enterprises|global|services|solutions|consult(?:ing|ants)?|holdings|logistics|technologies|international|investments?|communications|associates|industries|resources|motors|farms|foods|pharmacy|stores?)$/iu
// A line that only announces what follows: OFFICE ADDRESS, Head Office, Contact.
const LABEL = /^(?:(?:head|branch|corporate|registered|business|office|main|our)\s+)*(?:office|address|branch|contacts?|location|enquiries|hotlines?)(?:\s+address)?$/i
// Where a place is described by what it is next to. These are address lines even when they name a bank or a hotel.
const LANDMARK = /^(?:opp(?:osite)?|beside|behind|near|adjacent(?: to)?|off|along|after|before|by|inside|within|no|suite|shop|plot|block|flat|house|hse|km)\b\.?/i

// Titles people print before their names, and qualifications they print after.
const TITLE = '(?:mr|mrs|ms|miss|mallam|malam|dr|prof|professor|engr|engineer|arc|architect|barr|barrister|pharm|chief|high chief|alhaji|alh|alhaja|hajia|hajiya|hon|honourable|sen|senator|rev|reverend|pastor|pst|bishop|apostle|evang|evangelist|deacon|deaconess|elder|sir|dame|lady|otunba|oba|prince|princess|capt|captain|col|colonel|lt|maj|major|gen|general|brig|cdr|comrade|amb|ambassador|surv|tpl|esv|qs|bldr|sheikh|imam|ustaz|justice|hrh|hrm)'
const TITLED = new RegExp('^((?:' + TITLE + '\\.?\\s+|\\(\\s*' + TITLE + '\\.?\\s*\\)\\s*)+)(.+)$', 'i')
const CREDENTIALS = /(?:\s*,\s*|\s+)(?:ph\.?d|mba|m\.?sc|b\.?sc|fca|aca|acca|fnse|mnse|coren|mni|fnim|esq|san|jp|oon|ofr|mfr|con|psc|pmp|cfa|fcib|fcia|mnim|frcs|fwacs|mbbs|ll\.?[bm]|b\.?l|fnia|mnia|anipr|fnipr|rtd|retd)\.?(?=\s*,|\s*$)/gi
const RETIRED = /\s*\(\s*(?:rtd|retd|retired)\.?\s*\)/gi
const bareOf = x => x.replace(RETIRED, '').replace(CREDENTIALS, '').replace(/[,\s]+$/, '')
// Letters, initials, hyphens and apostrophes, with at most one comma for "SURNAME, Given".
const plainName = x => /^[\p{L}.'’\- ]+(?:,[\p{L}.'’\- ]+)?$/u.test(x) && x.trim().split(/\s+/).length <= 5
const known = x => norm(x).split(' ').some(w => GIVEN.has(w))

// Ordinary words that appear on cards and are not anyone's name. A line containing one is never taken or offered as a name.
const STOP = new Set(`the and of for in on at to a an your our we you with by from is are all every best quality reliable trusted general
dealer dealers sales supply supplies supplier suppliers contractor contractors merchant merchants bureau de change exchange dollar pound euro cfa riyal naira yuan
currency money transfer importer importers exporter exporters wholesale retail repairs maintenance installation printing branding design designs fashion catering
events rentals cleaning security construction building materials electronics phones accessories computers laptops furniture interior exterior decor farm farms food foods
kitchen restaurant bar lounge hotel suites travel travels tours cargo shipping clearing forwarding estate property properties homes land oil gas energy power solar water
health care clinic pharmacy beauty salon spa hair makeup wears boutique shoes bags store stores shop mart market plaza mall centre center office address branch tel mobile
email website contact call whatsapp follow us instagram facebook twitter rc bn no motto since est established welcome thank thanks comfort priority excellence integrity
innovation professional professionals experts expert affordable prices price home delivery nationwide worldwide open hours daily new kinds types etc more much also only here
now today future world life people business businesses card member membership id staff name signature date child children school schools academy agro allied motors
investment investments resources nigeria africa west international global services service solutions solution enterprise enterprises ventures company limited ltd plc`.split(/\s+/))

// Given names and surnames common in Nigeria, with common English and Arabic given names. A match is evidence, not proof.
const GIVEN = new Set(`ada adaeze adaobi adamu adanna ade adebayo adebola adedayo adedeji adekunle adeleke ademola adeniyi adenike adeola adesola adetola adewale adeyemi adeyinka
aisha akin akinola akinwale alaba amaka amara amina aminu anayo anthony arinze ayo ayodele ayomide azubuike babajide babatunde bello bisi bola bolaji bolanle bose bukola
chidi chidinma chiamaka chigozie chika chike chima chinedu chinelo chinenye chinonso chinwe chioma christiana chukwudi chukwuemeka chukwuma damilola daniel danjuma david
dayo dele deborah dotun dupe ebere ebuka edet efe ekene elizabeth emeka emmanuel enitan eniola esther eze ezinne fatima felix femi folake folasade funke funmilayo gabriel
garba gbenga gloria habiba hadiza halima hamza haruna hassan hauwa henry ibrahim idris ifeanyi ifeoma ifeyinwa ijeoma ike ikechukwu ikenna imran isaac ismail iyabo james
jide john joseph joshua jumoke kabir kabiru kayode kehinde kelechi kemi kingsley kola kunle ladi lanre lateef lola lukman maryam mary michael mohammed muhammad mojisola
mubarak murtala musa mustapha nasir ndidi nenadi ngozi nkechi nkem nneka nnamdi nonso nuhu obi obinna obioma oge okechukwu olabisi oladele olamide olawale olu oluchi
olufemi olumide oluseun oluwaseun oluwatobi omolara omotola onyeka onyinye opeyemi osagie osas oyin paul peter rasheed remi rotimi sadiq salisu samuel sani sanusi sarah
sade segun seun seyi shehu sola stephen sule suleiman taiwo temitope teni tobi tochukwu tolu tolulope tope tosin tunde uche uchenna uchechi ugo ugochi umar usman uzoma
victor victoria wale yakubu yemi yetunde yusuf zainab zara
abubakar adeleke adeyemo afolabi agbaje ajayi akande akinyemi akpan alabi aliyu amadi aremu atiku ayeni babangida balogun bakare dangote danladi duru ekwueme eke emenike
ezeh fashola gowon ibe igwe ikpeazu jibril kalu lawal madu mohammed nwachukwu nwosu obasanjo obi odukoya ogbonna ogunbanjo ogunleye ojo okafor okeke okonkwo okoro okoye
olaniyan olatunji oni onuoha onyema oyelaran salami sanni shittu soludo tinubu udoh ugwu umeh usoro uzor williams yaradua yusuf`.split(/\s+/))

/** The person in a line that opens with a title: "Engr. Musa A. Bello, FNSE" gives "Engr. Musa A. Bello". Empty when it is a job or a business. */
function titledName(x) {
  const m = x.match(TITLED); if (!m) return ''
  const bare = bareOf(m[2])
  if (!plainName(bare) || bare.includes(',') || bare.split(/\s+/).length > 4) return ''
  if (roles.test(bare) || orgs.test(bare) || streets.test(bare) || norm(bare).split(' ').some(w => w.length > 1 && STOP.has(w))) return ''
  return (m[1] + bare).replace(/\s+/g, ' ').trim()
}

export function parseBusinessCard(source) {
  /** @type {Record<string, string>} */
  const result = {}
  const rest = [], phones = [], emails = [], webs = []
  let roleAt = -1
  const lines = String(source).normalize('NFKC').replace(/\u00ad/g, '').split(/\r?\n|[|•·]+/).map(x => x.replace(/\s+/g, ' ').trim().replace(/^[^\p{L}\d+(@]+|[,;:\s]+$/gu, '')).filter(Boolean)
  lines.forEach((line, at) => {
    const tagged = line.match(/^(?:(?:full )?name|role|job title|title|position|company|organisation|organization|org|city|address)\s*[:–-]\s*(.+)$/i)
    if (tagged) { const key = /^city/i.test(line) ? 'city' : /^address/i.test(line) ? 'address' : /^(?:full )?name/i.test(line) ? 'name' : /^(company|org)/i.test(line) ? 'org' : 'role'; result[key] = tagged[1]; return }
    if (LABEL.test(line)) return
    // Email and web addresses are often read with stray spaces ("teni @ amara . example"), so they are looked for in a
    // copy with those spaces closed. If the line holds neither, the line itself is used: "Opp. Central Hotel" and
    // "K. Adeyinka" must keep their spaces.
    let x = line.replace(/\s*@\s*/g, '@').replace(/([A-Za-z0-9])\s*\.\s*(?=[a-zA-Z]{2,}\b)/g, '$1.')
    const had = emails.length + webs.length
    x = x.replace(/[a-z0-9_.'%+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}/ig, m => { emails.push(m); return ' ' })
    x = x.replace(/(?:https?:\/\/|www\.)[a-z0-9.-]+\.[a-z]{2,}(?:\/\S*)?|\b[a-z0-9-]+\.(?:com|org|ng|ai|edu|net|co|io|gov|africa|example|test)(?:\.[a-z]{2,})*(?:\/\S*)?/ig, m => { webs.push(m.replace(/[.,;)]+$/, '')); return ' ' })
    if (emails.length + webs.length === had) x = line
    x = x.replace(/(?:\+|00)?\d(?:[\d\s().‐‑–—-]{5,22}\d)/g, m => { const phone = cardPhone(m); if (!/^\+?\d{7,15}$/.test(phone)) return m; phones.push(phone); return ' ' })
    if (x !== line && (!x.trim() || /^(?:(?:e-?mail|personal|work|ng|tel(?:ephone)?|phone|cell|office|mobile|fax|web(?:site)?|whats ?app|contact|hotline|direct|url|[a-z]\b)[\s:/,.()-]*)+$/i.test(x.trim()))) return
    if (x.includes('@') || /^[+\d(]/.test(x) && !streets.test(x) && !cityNames.test(x)) return
    x = x.trim().replace(/^[-:.,\s*"“”‘’']+|[,\s*"“”‘’']+$/g, '')
    const person = titledName(x)
    if (person) { rest.push({ text: person, at, titled: true }); return }
    const city = cityIn(x)
    const personLike = city && !/[\d,]/.test(x) && plainName(x) && known(x.replace(cityNames, ' '))
    if (LANDMARK.test(x) || streets.test(x) || city && !personLike && !orgs.test(x) && !roles.test(x) && x.split(' ').length < 6) {
      if (city) result.city = city
      if (LANDMARK.test(x) || streets.test(x) || x.split(',').length > 2) result.address = [result.address, x].filter(Boolean).join(', ')
      return
    }
    if (/^(nigeria|nigeria,? west africa|contact|tel|mobile|e-mail|africa|email|phone|website|www)$/i.test(x)) return
    x = x.replace(/^[-:.,\s]+|[.,\s]+$/g, '')
    if (x.length < 2 || x.length > 150 || (x.match(/\p{L}/gu) || []).length < 3) return // nothing, or a stray mark read from a picture
    if (roles.test(x)) {
      // "Chinedu Eze - Chief Executive Officer": the person, then the job
      const both = x.match(/^(.+?)\s*(?:,|\s[-–—]\s|\/)\s*(.+)$/)
      if (both && plainName(both[1]) && both[1].trim().split(/\s+/).length >= 2 && !roles.test(both[1]) && !orgs.test(both[1]) && roles.test(both[2])) {
        rest.push({ text: both[1].trim(), at, beside: true })
        if (!result.role) { result.role = both[2].trim(); roleAt = at }
        return
      }
    }
    if (!result.role && roles.test(x) && !/\b(ltd|plc|limited|inc|llc)\b/i.test(x)) { result.role = x; roleAt = at; return }
    if (!result.org && (orgs.test(x) || FUSED.test(x))) { result.org = x; return }
    rest.push({ text: x, at })
  })
  if (phones[0]) result.phone = phones[0]
  if (emails[0]) result.email = emails[0]
  if (webs[0]) result.website = webs[0].replace(/^www[.]/i, 'www.')

  // The name is chosen on evidence: a title, a job title on the next line or the same line, the email address,
  // a familiar given name or surname. A line of ordinary business words is never a name. With no evidence the
  // name is left empty and the plausible lines are offered, because a wrong name is worse than a blank.
  const stem = norm(emails[0]?.split('@')[0] || '').replaceAll(' ', '')
  const score = c => {
    const bare = bareOf(c.titled ? c.text.replace(TITLED, '$2') : c.text)
    const tokens = bare.trim().split(/\s+/).filter(Boolean), words = tokens.map(norm).filter(Boolean)
    if (!plainName(bare) || !tokens.length) return -99
    let s = 0
    if (c.titled) s += 5
    if (c.beside) s += 3
    if (roleAt >= 0 && c.at === roleAt - 1) s += 3; else if (roleAt >= 0 && c.at === roleAt + 1) s += 1
    const familiar = words.filter(w => GIVEN.has(w)).length
    if (familiar) s += 3 + (familiar > 1 ? 1 : 0)
    s += words.filter(w => w.length > 2 && stem.includes(w)).length * 4
    if (tokens.length >= 2 && tokens.length <= 3 && tokens.every(t => /^\p{Lu}/u.test(t))) s += 1
    if (words.some(w => w.length > 1 && STOP.has(w))) s -= 5 // a single letter is an initial, not the word "a"
    if (!c.titled && (orgs.test(bare) || streets.test(bare) || roles.test(bare) || !familiar && cityNames.test(bare))) s -= 5
    return s
  }
  const ranked = rest.map(c => ({ ...c, score: score(c) })).sort((a, b) => b.score - a.score || a.at - b.at)
  if (!result.name) result.name = ranked[0]?.score >= 3 ? bareOf(ranked[0].text) : ''
  // A line is offered only if it reads like a name: each word capitalised, each an initial or a word with a vowel in
  // it, and at least one of three letters or more. Scraps of misread print ("Rr ae Se") are not offered.
  const nameLike = text => {
    const words = bareOf(text).replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean)
    return words.length >= 2 && words.every(w => /^\p{Lu}\.?$/u.test(w) || /^\p{Lu}[\p{L}'’.-]+$/u.test(w) && /[aeiouy]/i.test(w)) && words.some(w => w.replace(/[^\p{L}]/gu, '').length >= 3)
  }
  const nameChoices = result.name ? [] : ranked.filter(c => c.score >= 0 && nameLike(c.text)).slice(0, 3).map(c => c.text)
  const remain = rest.map(c => c.text).filter(x => x !== result.name && !ranked.some(c => c.titled && c.text === x) && !nameChoices.includes(x) && !/\d{3}|@/.test(x))
  if (!result.org && remain[0]) result.org = remain.find(x => norm(x).split(' ').some(w => STOP.has(w)) || x === x.toUpperCase()) || remain[0]
  if (!result.org && result.website && /^[A-Z][a-zA-Z0-9-]+\.(?:ai|com|io)$/i.test(result.website) && /[A-Z]/.test(result.website)) result.org = result.website
  // Misread scraps: one to three small letters left after a company's ending, and address parts with no letter or digit in them.
  if (result.org) result.org = result.org.replace(/^(.*\b(?:LIMITED|Limited|LTD|Ltd|PLC|Plc|INC|Inc|LLC)\.?)\s+[a-z|.,'’-]{1,3}$/, '$1')
  if (result.address) result.address = result.address.split(',').map(part => part.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w) || /^[-–&/]$/.test(w)).join(' ').replace(/^[-–&/]\s+|\s+[-–&/]$/g, '')).filter(part => part && !/^\p{L}$/u.test(part) && !/^\p{Ll}{2}$/u.test(part)).join(', ') // not a lone letter or two small ones
  if (!result.city && result.address) result.city = cityIn(result.address)
  return { values: result, phones: unique(phones), emails: unique(emails), noName: !result.name, nameChoices }
}

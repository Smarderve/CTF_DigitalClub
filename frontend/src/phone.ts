export interface PhoneCountry {
  iso: string;
  name: string;
  dial: string;
  minDigits: number;
  maxDigits: number;
  pattern: number[];
}

// iso|name|dial code|min national digits|max national digits|national grouping
const COUNTRY_DATA = `
AF|Afghanistan|93|9|9|2,3,4
AL|Albania|355|9|9|3,3,3
DZ|Algeria|213|9|9|3,2,2,2
AO|Angola|244|9|9|3,3,3
AR|Argentina|54|10|10|2,4,4
AM|Armenia|374|8|8|2,3,3
AU|Australia|61|9|9|3,3,3
AT|Austria|43|10|11|3,3,4
AZ|Azerbaijan|994|9|9|2,3,2,2
BS|Bahamas|1242|7|7|3,4
BH|Bahrain|973|8|8|4,4
BD|Bangladesh|880|10|10|4,3,3
BB|Barbados|1246|7|7|3,4
BY|Belarus|375|9|9|2,3,2,2
BE|Belgium|32|9|9|3,2,2,2
BZ|Belize|501|7|7|3,4
BJ|Benin|229|8|8|2,2,2,2
BT|Bhutan|975|8|8|2,2,2,2
BO|Bolivia|591|8|8|2,3,3
BA|Bosnia and Herzegovina|387|8|8|2,3,3
BW|Botswana|267|8|8|2,2,2,2
BR|Brazil|55|10|11|2,5,4
BN|Brunei|673|7|7|3,4
BG|Bulgaria|359|9|9|2,3,4
BF|Burkina Faso|226|8|8|2,2,2,2
BI|Burundi|257|8|8|2,2,2,2
KH|Cambodia|855|9|9|2,3,4
CM|Cameroon|237|9|9|3,2,2,2
CA|Canada|1|10|10|3,3,4
CV|Cabo Verde|238|7|7|3,2,2
CF|Central African Republic|236|8|8|2,2,2,2
TD|Chad|235|8|8|2,2,2,2
CL|Chile|56|9|9|1,4,4
CN|China|86|11|11|3,4,4
CO|Colombia|57|10|10|3,3,4
KM|Comoros|269|7|7|3,2,2
CG|Congo|242|9|9|3,3,3
CD|DR Congo|243|9|9|3,3,3
CR|Costa Rica|506|8|8|4,4
CI|Côte d'Ivoire|225|10|10|2,2,2,2,2
HR|Croatia|385|9|9|3,3,3
CU|Cuba|53|8|8|4,4
CY|Cyprus|357|8|8|4,4
CZ|Czechia|420|9|9|3,3,3
DK|Denmark|45|8|8|2,2,2,2
DJ|Djibouti|253|8|8|2,2,2,2
DO|Dominican Republic|1809|7|7|3,4
EC|Ecuador|593|9|9|2,3,4
EG|Egypt|20|10|10|3,3,4
SV|El Salvador|503|8|8|4,4
GQ|Equatorial Guinea|240|9|9|3,3,3
ER|Eritrea|291|7|7|3,2,2
EE|Estonia|372|8|8|4,4
SZ|Eswatini|268|8|8|2,2,2,2
ET|Ethiopia|251|9|9|3,3,3
FJ|Fiji|679|7|7|3,4
FI|Finland|358|9|10|3,3,4
FR|France|33|9|9|1,2,2,2,2
GA|Gabon|241|8|8|2,2,2,2
GM|Gambia|220|7|7|3,4
GE|Georgia|995|9|9|3,2,2,2
DE|Germany|49|10|11|3,3,4
GH|Ghana|233|9|9|3,3,3
GR|Greece|30|10|10|3,3,4
GT|Guatemala|502|8|8|4,4
GN|Guinea|224|9|9|3,3,3
GW|Guinea-Bissau|245|9|9|3,3,3
GY|Guyana|592|7|7|3,4
HT|Haiti|509|8|8|4,4
HN|Honduras|504|8|8|4,4
HK|Hong Kong|852|8|8|4,4
HU|Hungary|36|9|9|3,3,3
IS|Iceland|354|7|7|3,4
IN|India|91|10|10|5,5
ID|Indonesia|62|10|12|3,4,4
IR|Iran|98|10|10|3,3,4
IQ|Iraq|964|10|10|3,3,4
IE|Ireland|353|9|9|2,3,4
IL|Israel|972|9|9|2,3,4
IT|Italy|39|10|10|3,3,4
JM|Jamaica|1876|7|7|3,4
JP|Japan|81|10|10|2,4,4
JO|Jordan|962|9|9|2,3,4
KZ|Kazakhstan|7|10|10|3,3,2,2
KE|Kenya|254|9|9|3,3,3
KW|Kuwait|965|8|8|4,4
KG|Kyrgyzstan|996|9|9|3,3,3
LA|Laos|856|8|10|2,3,4
LV|Latvia|371|8|8|2,2,2,2
LB|Lebanon|961|8|8|2,3,3
LS|Lesotho|266|8|8|2,2,2,2
LR|Liberia|231|8|8|2,2,2,2
LY|Libya|218|9|9|3,3,3
LI|Liechtenstein|423|7|7|3,4
LT|Lithuania|370|8|8|4,4
LU|Luxembourg|352|8|9|3,3,3
MG|Madagascar|261|9|9|3,3,3
MW|Malawi|265|9|9|3,3,3
MY|Malaysia|60|9|10|2,3,4
MV|Maldives|960|7|7|3,4
ML|Mali|223|8|8|2,2,2,2
MT|Malta|356|8|8|4,4
MR|Mauritania|222|8|8|2,2,2,2
MU|Mauritius|230|8|8|4,4
MX|Mexico|52|10|10|3,3,4
MD|Moldova|373|8|8|2,3,3
MC|Monaco|377|8|9|4,4
MN|Mongolia|976|8|8|4,4
ME|Montenegro|382|8|8|4,4
MA|Morocco|212|9|9|3,3,3
MZ|Mozambique|258|9|9|3,3,3
MM|Myanmar|95|8|10|3,3,3
NA|Namibia|264|9|9|3,3,3
NP|Nepal|977|10|10|3,3,4
NL|Netherlands|31|9|9|1,4,4
NZ|New Zealand|64|8|10|2,3,4
NI|Nicaragua|505|8|8|4,4
NE|Niger|227|8|8|2,2,2,2
NG|Nigeria|234|10|10|3,3,4
MK|North Macedonia|389|8|8|2,3,3
NO|Norway|47|8|8|4,4
OM|Oman|968|8|8|4,4
PK|Pakistan|92|10|10|3,3,4
PA|Panama|507|8|8|4,4
PG|Papua New Guinea|675|7|8|4,4
PY|Paraguay|595|9|9|3,3,3
PE|Peru|51|9|9|3,3,3
PH|Philippines|63|10|10|3,3,4
PL|Poland|48|9|9|3,3,3
PT|Portugal|351|9|9|3,3,3
QA|Qatar|974|8|8|4,4
RO|Romania|40|9|9|3,3,3
RU|Russia|7|10|10|3,3,2,2
RW|Rwanda|250|9|9|3,3,3
SA|Saudi Arabia|966|9|9|2,3,4
SN|Senegal|221|9|9|3,3,3
RS|Serbia|381|9|9|3,3,3
SC|Seychelles|248|7|7|3,2,2
SL|Sierra Leone|232|8|8|2,2,2,2
SG|Singapore|65|8|8|4,4
SK|Slovakia|421|9|9|3,3,3
SI|Slovenia|386|8|8|4,4
SO|Somalia|252|9|9|3,3,3
ZA|South Africa|27|9|9|3,3,3
KR|South Korea|82|9|10|2,4,4
SS|South Sudan|211|9|9|3,3,3
ES|Spain|34|9|9|3,3,3
LK|Sri Lanka|94|9|9|2,3,4
SD|Sudan|249|9|9|3,3,3
SR|Suriname|597|7|7|3,4
SE|Sweden|46|9|9|2,3,2,2
CH|Switzerland|41|9|9|2,3,2,2
SY|Syria|963|9|9|3,3,3
TW|Taiwan|886|9|9|3,3,3
TJ|Tajikistan|992|9|9|3,3,3
TZ|Tanzania|255|9|9|3,3,3
TH|Thailand|66|9|9|2,3,4
TL|Timor-Leste|670|7|8|3,4
TG|Togo|228|8|8|2,2,2,2
TT|Trinidad and Tobago|1868|7|7|3,4
TN|Tunisia|216|8|8|2,2,2,2
TR|Türkiye|90|10|10|3,3,4
TM|Turkmenistan|993|8|8|2,2,2,2
UG|Uganda|256|9|9|3,3,3
UA|Ukraine|380|9|9|2,3,2,2
AE|United Arab Emirates|971|9|9|2,3,4
GB|United Kingdom|44|10|10|4,3,3
US|United States|1|10|10|3,3,4
UY|Uruguay|598|8|8|4,4
UZ|Uzbekistan|998|9|9|2,3,2,2
VE|Venezuela|58|10|10|3,3,4
VN|Vietnam|84|9|9|3,3,3
YE|Yemen|967|9|9|3,3,3
ZM|Zambia|260|9|9|3,3,3
ZW|Zimbabwe|263|9|9|3,3,3
`.trim();

export const COUNTRIES: PhoneCountry[] = COUNTRY_DATA.split("\n").map((line) => {
  const [iso, name, dial, minDigits, maxDigits, pattern] = line.split("|");
  return {
    iso,
    name,
    dial,
    minDigits: Number(minDigits),
    maxDigits: Number(maxDigits),
    pattern: pattern.split(",").map(Number),
  };
});

export const DEFAULT_COUNTRY: PhoneCountry =
  COUNTRIES.find((country) => country.iso === "TZ") ?? COUNTRIES[0];

const COUNTRIES_BY_DIAL = [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length);

export function flagUrl(iso: string): string {
  return `https://flagcdn.com/w40/${iso.toLowerCase()}.png`;
}

export function findCountry(iso: string): PhoneCountry | undefined {
  return COUNTRIES.find((country) => country.iso === iso);
}

export function formatNational(country: PhoneCountry, digits: string): string {
  const parts: string[] = [];
  let index = 0;
  for (const size of country.pattern) {
    if (index >= digits.length) break;
    parts.push(digits.slice(index, index + size));
    index += size;
  }
  if (index < digits.length) parts.push(digits.slice(index));
  return parts.join(" ");
}

/**
 * Normalise typed or pasted text into a country plus national digits.
 * Accepts +255..., 00255..., a pasted leading dial code or a local trunk 0.
 */
export function parsePhoneInput(
  country: PhoneCountry,
  raw: string,
): { country: PhoneCountry; digits: string } {
  const trimmed = raw.trim();
  let target = country;
  let digits = trimmed.replace(/\D/g, "");

  if (trimmed.startsWith("+") || trimmed.startsWith("00")) {
    const international = trimmed.startsWith("+") ? digits : digits.replace(/^00/, "");
    const match = COUNTRIES_BY_DIAL.find((item) => international.startsWith(item.dial));
    if (match) {
      target = match;
      digits = international.slice(match.dial.length);
    }
  } else {
    // Prevent a duplicated country code typed into the national field.
    if (
      digits.startsWith(target.dial) &&
      digits.length - target.dial.length >= target.minDigits
    ) {
      digits = digits.slice(target.dial.length);
    }
    // Strip the national trunk prefix (for example the leading 0 in 0712...).
    if (digits.startsWith("0")) digits = digits.slice(1);
  }

  digits = digits.replace(/\D/g, "").slice(0, target.maxDigits);
  return { country: target, digits };
}

export function validateNationalPhone(country: PhoneCountry, digits: string): string | null {
  if (!digits) return "Enter your phone number.";
  if (digits.length < country.minDigits) {
    return `Enter a valid ${country.name} phone number (${country.minDigits} digits).`;
  }
  if (digits.length > country.maxDigits) {
    return `Enter a valid ${country.name} phone number (up to ${country.maxDigits} digits).`;
  }
  return null;
}

export function normalizePhoneDigits(digits: string, country: PhoneCountry): string {
  return digits.replace(/\D/g, "").slice(0, country.maxDigits);
}

export function toE164(country: PhoneCountry, digits: string): string {
  return `+${country.dial}${digits}`;
}

package main

import "sort"

type tdwgTarget struct {
	ISO       int
	Continent string
}

// tdwgToIso maps TDWG Level-3 botanical geography codes (used by Kew POWO)
// to ISO 3166-1 numeric country codes and MyGarden continent codes.
var tdwgToIso = map[string]tdwgTarget{
	// Oceania (OC)
	"NSW": {36, "OC"}, "VIC": {36, "OC"}, "TAS": {36, "OC"}, "QLD": {36, "OC"},
	"WAU": {36, "OC"}, "SOA": {36, "OC"}, "NTA": {36, "OC"}, "NFK": {36, "OC"}, "LHI": {36, "OC"},
	"MAQ": {36, "OC"}, "XMS": {36, "OC"}, "CKI": {36, "OC"},
	"NZN": {554, "OC"}, "NZS": {554, "OC"}, "CTM": {554, "OC"}, "KER": {554, "OC"}, "ATP": {554, "OC"},
	"NWC": {540, "OC"}, "FIJ": {242, "OC"}, "VAN": {548, "OC"}, "SOL": {90, "OC"}, "SCZ": {90, "OC"},
	"NWJ": {598, "OC"}, "NWG": {598, "OC"}, "BIS": {598, "OC"},

	// South America (SA)
	"BZC": {76, "SA"}, "BZE": {76, "SA"}, "BZL": {76, "SA"}, "BZN": {76, "SA"}, "BZS": {76, "SA"},
	"AGW": {32, "SA"}, "AGE": {32, "SA"}, "AGS": {32, "SA"}, "AGH": {32, "SA"},
	"PAR": {600, "SA"}, "URU": {858, "SA"}, "BOL": {68, "SA"}, "PER": {604, "SA"},
	"ECU": {218, "SA"}, "GAL": {218, "SA"}, "CLM": {170, "SA"}, "VEN": {862, "SA"}, "VNA": {862, "SA"},
	"GUY": {328, "SA"}, "SUR": {740, "SA"}, "FAL": {238, "SA"},
	"CLC": {152, "SA"}, "CLN": {152, "SA"}, "CLS": {152, "SA"}, "EAS": {152, "SA"}, "JNF": {152, "SA"}, "DSV": {152, "SA"},

	// North & Central America (NA)
	"MXC": {484, "NA"}, "MXE": {484, "NA"}, "MXG": {484, "NA"}, "MXI": {484, "NA"},
	"MXN": {484, "NA"}, "MXS": {484, "NA"}, "MXT": {484, "NA"},
	"GUA": {320, "NA"}, "BLZ": {84, "NA"}, "HON": {340, "NA"}, "ELS": {222, "NA"},
	"NIC": {558, "NA"}, "COS": {188, "NA"}, "PAN": {591, "NA"},
	"CUB": {192, "NA"}, "JAM": {388, "NA"}, "HAI": {332, "NA"}, "DOM": {214, "NA"},
	"PUE": {630, "NA"}, "BAH": {44, "NA"}, "TRT": {780, "NA"}, "GNL": {304, "NA"},
	"FLA": {840, "NA"}, "CAL": {840, "NA"}, "TEX": {840, "NA"}, "ARI": {840, "NA"},
	"NWM": {840, "NA"}, "GEO": {840, "NA"}, "SCA": {840, "NA"}, "NCA": {840, "NA"},
	"VRG": {840, "NA"}, "ALA": {840, "NA"}, "MSI": {840, "NA"}, "LOU": {840, "NA"},
	"TEN": {840, "NA"}, "KTY": {840, "NA"}, "OHI": {840, "NA"}, "PEN": {840, "NA"},
	"NWY": {840, "NA"}, "MAS": {840, "NA"}, "ORE": {840, "NA"}, "WAS": {840, "NA"}, "WAS-OO": {840, "NA"},
	"ALU": {840, "NA"}, "ARK": {840, "NA"}, "ASK": {840, "NA"}, "CNT": {840, "NA"},
	"COL": {840, "NA"}, "DEL": {840, "NA"}, "HAW": {840, "NA"}, "IDA": {840, "NA"},
	"ILL": {840, "NA"}, "INI": {840, "NA"}, "IOW": {840, "NA"}, "KAN": {840, "NA"},
	"MAI": {840, "NA"}, "MIC": {840, "NA"}, "MIN": {840, "NA"}, "MRY": {840, "NA"},
	"MSO": {840, "NA"}, "NDA": {840, "NA"}, "NEB": {840, "NA"}, "NEV": {840, "NA"},
	"NWH": {840, "NA"}, "OKL": {840, "NA"}, "RHO": {840, "NA"}, "SDA": {840, "NA"},
	"UTA": {840, "NA"}, "VER": {840, "NA"}, "WDC": {840, "NA"}, "WIS": {840, "NA"},
	"WVA": {840, "NA"}, "WYO": {840, "NA"},
	"ONT": {124, "NA"}, "QUE": {124, "NA"}, "BRC": {124, "NA"},
	"ABT": {124, "NA"}, "LAB": {124, "NA"}, "MAN": {124, "NA"}, "NBR": {124, "NA"},
	"NFL": {124, "NA"}, "NSC": {124, "NA"}, "NUN": {124, "NA"}, "NWT": {124, "NA"},
	"PEI": {124, "NA"}, "SAS": {124, "NA"}, "YUK": {124, "NA"},

	// Europe (EU)
	"SPA": {724, "EU"}, "BAL": {724, "EU"}, "CNY": {724, "EU"},
	"POR": {620, "EU"}, "AZO": {620, "EU"}, "MDR": {620, "EU"},
	"FRA": {250, "EU"}, "COR": {250, "EU"},
	"ITA": {380, "EU"}, "SAR": {380, "EU"}, "SIC": {380, "EU"},
	"GRC": {300, "EU"}, "KRI": {300, "EU"}, "EAI": {300, "EU"},
	"GRB": {826, "EU"}, "IRE": {372, "EU"}, "GER": {276, "EU"}, "SWI": {756, "EU"},
	"AUT": {40, "EU"}, "NET": {528, "EU"}, "BGM": {56, "EU"}, "DEN": {208, "EU"}, "FOR": {208, "EU"},
	"NOR": {578, "EU"}, "SVA": {578, "EU"}, "SWE": {752, "EU"}, "FIN": {246, "EU"}, "ICE": {352, "EU"},
	"POL": {616, "EU"}, "CZE": {203, "EU"}, "SVK": {703, "EU"}, "HUN": {348, "EU"},
	"ROM": {642, "EU"}, "BUL": {100, "EU"}, "UKR": {804, "EU"}, "KRY": {804, "EU"}, "BLR": {112, "EU"},
	"YUG": {688, "EU"}, "CRO": {191, "EU"}, "SLO": {705, "EU"}, "BOS": {70, "EU"},
	"ALB": {8, "EU"}, "MKD": {807, "EU"}, "MNT": {499, "EU"},
	"CYP": {196, "EU"}, "LIT": {440, "EU"}, "LAT": {428, "EU"}, "EST": {233, "EU"},

	// Africa (AF)
	"CPP": {710, "AF"}, "NAT": {710, "AF"}, "OFS": {710, "AF"}, "TVL": {710, "AF"},
	"NAM": {516, "AF"}, "CPV": {516, "AF"}, "BOT": {72, "AF"}, "LES": {426, "AF"}, "SWZ": {748, "AF"},
	"ZIM": {716, "AF"}, "MOZ": {508, "AF"}, "ZAM": {894, "AF"}, "MLW": {454, "AF"},
	"ANG": {24, "AF"}, "CAB": {24, "AF"}, "TAN": {834, "AF"}, "KEN": {404, "AF"}, "UGA": {800, "AF"},
	"ETH": {231, "AF"}, "ERI": {232, "AF"}, "SOM": {706, "AF"}, "SUD": {729, "AF"},
	"EGY": {818, "AF"}, "SIN": {818, "AF"}, "LBY": {434, "AF"}, "TUN": {788, "AF"}, "ALG": {12, "AF"},
	"MOR": {504, "AF"}, "WSA": {732, "AF"}, "MDG": {450, "AF"}, "CMN": {120, "AF"}, "CMR": {120, "AF"},
	"NGA": {566, "AF"}, "GHA": {288, "AF"}, "IVO": {384, "AF"}, "ZAI": {180, "AF"}, "CON": {178, "AF"},
	"GAB": {266, "AF"}, "EQG": {226, "AF"}, "SEN": {686, "AF"}, "MLI": {466, "AF"},
	"BEN": {204, "AF"}, "BKN": {854, "AF"}, "CHA": {148, "AF"}, "GAM": {270, "AF"},
	"GNB": {624, "AF"}, "GUI": {324, "AF"}, "LBR": {430, "AF"}, "MTN": {478, "AF"},
	"NGR": {562, "AF"}, "SIE": {694, "AF"}, "TOG": {768, "AF"},
	"RWA": {646, "AF"}, "BUR": {108, "AF"}, "DJI": {262, "AF"}, "CAF": {140, "AF"},

	// Asia (AS)
	"CHC": {156, "AS"}, "CHH": {156, "AS"}, "CHI": {156, "AS"}, "CHM": {156, "AS"},
	"CHN": {156, "AS"}, "CHQ": {156, "AS"}, "CHS": {156, "AS"}, "CHT": {156, "AS"}, "CHX": {156, "AS"},
	"TAI": {158, "AS"}, "JAP": {392, "AS"}, "NNS": {392, "AS"}, "OGA": {392, "AS"}, "KZN": {392, "AS"},
	"KOR": {410, "AS"}, "KRN": {408, "AS"},
	"IND": {356, "AS"}, "ASS": {356, "AS"}, "EHM": {356, "AS"}, "WHM": {356, "AS"},
	"AND": {356, "AS"}, "LDV": {356, "AS"}, "NCB": {356, "AS"}, "NEP": {524, "AS"},
	"BHU": {64, "AS"}, "BAN": {50, "AS"}, "SRL": {144, "AS"}, "PAK": {586, "AS"},
	"MYA": {104, "AS"}, "THA": {764, "AS"}, "LAO": {418, "AS"}, "CBD": {116, "AS"}, "VIE": {704, "AS"},
	"MLY": {458, "AS"}, "BOR": {458, "AS"}, "SUM": {360, "AS"}, "JAW": {360, "AS"},
	"SUL": {360, "AS"}, "MOL": {360, "AS"}, "LSI": {360, "AS"}, "PHI": {608, "AS"},
	"TUR": {792, "AS"}, "TUE": {792, "AS"}, "IRN": {364, "AS"}, "IRQ": {368, "AS"},
	"SYR": {760, "AS"}, "LBS": {422, "AS"}, "PAL": {376, "AS"}, "JOR": {400, "AS"},
	"SAU": {682, "AS"}, "KUW": {414, "AS"}, "OMA": {512, "AS"}, "YEM": {887, "AS"}, "SOC": {887, "AS"},
	"AFG": {4, "AS"}, "KAZ": {398, "AS"}, "UZB": {860, "AS"}, "KGZ": {417, "AS"}, "TZK": {762, "AS"},
	"TKM": {795, "AS"}, "MON": {496, "AS"}, "TCS": {268, "AS"},
}

// iso2ToTarget maps all ISO 3166-1 alpha-2 codes present in world-map.json
// to their numeric ISO 3166-1 IDs and MyGarden continent codes.
var iso2ToTarget = map[string]tdwgTarget{
	// Oceania (OC)
	"AU": {36, "OC"}, "FJ": {242, "OC"}, "NC": {540, "OC"}, "NZ": {554, "OC"},
	"PG": {598, "OC"}, "SB": {90, "OC"}, "TL": {626, "OC"}, "VU": {548, "OC"},

	// South America (SA)
	"AR": {32, "SA"}, "BO": {68, "SA"}, "BR": {76, "SA"}, "CL": {152, "SA"},
	"CO": {170, "SA"}, "EC": {218, "SA"}, "FK": {238, "SA"}, "GY": {328, "SA"},
	"PE": {604, "SA"}, "PY": {600, "SA"}, "SR": {740, "SA"}, "UY": {858, "SA"}, "VE": {862, "SA"},

	// North & Central America (NA)
	"BS": {44, "NA"}, "BZ": {84, "NA"}, "CA": {124, "NA"}, "CR": {188, "NA"},
	"CU": {192, "NA"}, "DO": {214, "NA"}, "GL": {304, "NA"}, "GT": {320, "NA"},
	"HN": {340, "NA"}, "HT": {332, "NA"}, "JM": {388, "NA"}, "MX": {484, "NA"},
	"NI": {558, "NA"}, "PA": {591, "NA"}, "PR": {630, "NA"}, "SV": {222, "NA"},
	"TT": {780, "NA"}, "US": {840, "NA"},

	// Europe (EU)
	"AL": {8, "EU"}, "AT": {40, "EU"}, "BA": {70, "EU"}, "BE": {56, "EU"},
	"BG": {100, "EU"}, "BY": {112, "EU"}, "CH": {756, "EU"}, "CY": {196, "EU"},
	"CZ": {203, "EU"}, "DE": {276, "EU"}, "DK": {208, "EU"}, "EE": {233, "EU"},
	"ES": {724, "EU"}, "FI": {246, "EU"}, "FR": {250, "EU"}, "GB": {826, "EU"},
	"GR": {300, "EU"}, "HR": {191, "EU"}, "HU": {348, "EU"}, "IE": {372, "EU"},
	"IS": {352, "EU"}, "IT": {380, "EU"}, "LT": {440, "EU"}, "LU": {442, "EU"},
	"LV": {428, "EU"}, "MD": {498, "EU"}, "ME": {499, "EU"}, "MK": {807, "EU"},
	"NL": {528, "EU"}, "NO": {578, "EU"}, "PL": {616, "EU"}, "PT": {620, "EU"},
	"RO": {642, "EU"}, "RS": {688, "EU"}, "SE": {752, "EU"}, "SI": {705, "EU"},
	"SK": {703, "EU"}, "UA": {804, "EU"},

	// Africa (AF)
	"AO": {24, "AF"}, "BF": {854, "AF"}, "BI": {108, "AF"}, "BJ": {204, "AF"},
	"BW": {72, "AF"}, "CD": {180, "AF"}, "CF": {140, "AF"}, "CG": {178, "AF"},
	"CI": {384, "AF"}, "CM": {120, "AF"}, "DJ": {262, "AF"}, "DZ": {12, "AF"},
	"EG": {818, "AF"}, "EH": {732, "AF"}, "ER": {232, "AF"}, "ET": {231, "AF"},
	"GA": {266, "AF"}, "GH": {288, "AF"}, "GM": {270, "AF"}, "GN": {324, "AF"},
	"GQ": {226, "AF"}, "GW": {624, "AF"}, "KE": {404, "AF"}, "LR": {430, "AF"},
	"LS": {426, "AF"}, "LY": {434, "AF"}, "MA": {504, "AF"}, "MG": {450, "AF"},
	"ML": {466, "AF"}, "MR": {478, "AF"}, "MW": {454, "AF"}, "MZ": {508, "AF"},
	"NA": {516, "AF"}, "NE": {562, "AF"}, "NG": {566, "AF"}, "RW": {646, "AF"},
	"SD": {729, "AF"}, "SL": {694, "AF"}, "SN": {686, "AF"}, "SO": {706, "AF"},
	"SS": {728, "AF"}, "SZ": {748, "AF"}, "TD": {148, "AF"}, "TG": {768, "AF"},
	"TN": {788, "AF"}, "TZ": {834, "AF"}, "UG": {800, "AF"}, "ZA": {710, "AF"},
	"ZM": {894, "AF"}, "ZW": {716, "AF"},

	// Asia (AS)
	"AE": {784, "AS"}, "AF": {4, "AS"}, "AM": {51, "AS"}, "AZ": {31, "AS"},
	"BD": {50, "AS"}, "BN": {96, "AS"}, "BT": {64, "AS"}, "CN": {156, "AS"},
	"GE": {268, "AS"}, "ID": {360, "AS"}, "IL": {376, "AS"}, "IN": {356, "AS"},
	"IQ": {368, "AS"}, "IR": {364, "AS"}, "JO": {400, "AS"}, "JP": {392, "AS"},
	"KG": {417, "AS"}, "KH": {116, "AS"}, "KP": {408, "AS"}, "KR": {410, "AS"},
	"KW": {414, "AS"}, "KZ": {398, "AS"}, "LA": {418, "AS"}, "LB": {422, "AS"},
	"LK": {144, "AS"}, "MM": {104, "AS"}, "MN": {496, "AS"}, "MY": {458, "AS"},
	"NP": {524, "AS"}, "OM": {512, "AS"}, "PH": {608, "AS"}, "PK": {586, "AS"},
	"PS": {275, "AS"}, "QA": {634, "AS"}, "SA": {682, "AS"}, "SY": {760, "AS"},
	"TH": {764, "AS"}, "TJ": {762, "AS"}, "TM": {795, "AS"}, "TR": {792, "AS"},
	"TW": {158, "AS"}, "UZ": {860, "AS"}, "VN": {704, "AS"}, "YE": {887, "AS"},
}

var numericToIso2 = map[int]string{}

func init() {
	for iso2, target := range iso2ToTarget {
		numericToIso2[target.ISO] = iso2
	}
}

// NumericToIso2 returns the ISO 3166-1 alpha-2 code for a world-map numeric country ID.
func NumericToIso2(num int) (string, bool) {
	code, ok := numericToIso2[num]
	return code, ok
}

// IsValidWorldIso2 checks whether an ISO 3166-1 alpha-2 code maps to a valid country in world-map.json.
func IsValidWorldIso2(code string, validWorldIso map[int]bool) bool {
	t, ok := iso2ToTarget[code]
	return ok && validWorldIso[t.ISO]
}

// FilterValidIso2 filters, deduplicates, and sorts ISO 3166-1 alpha-2 country codes
// against world-map.json, returning the codes and the dominant continent code.
func FilterValidIso2(iso2List []string, validWorldIso map[int]bool) ([]string, string) {
	seen := make(map[string]bool)
	contCounts := make(map[string]int)
	for _, code := range iso2List {
		t, ok := iso2ToTarget[code]
		if !ok || !validWorldIso[t.ISO] {
			continue
		}
		if !seen[code] {
			seen[code] = true
			contCounts[t.Continent]++
		}
	}
	out := make([]string, 0, len(seen))
	for code := range seen {
		out = append(out, code)
	}
	sort.Strings(out)

	bestCont := ""
	bestCount := 0
	for _, c := range []string{"AF", "AS", "EU", "NA", "SA", "OC"} {
		if contCounts[c] > bestCount {
			bestCount = contCounts[c]
			bestCont = c
		}
	}
	return out, bestCont
}

// MapTdwgToIso2 converts POWO TDWG Level-3 region codes into deduplicated ISO 3166-1 alpha-2
// codes filtered against world-map.json, and returns the most frequent continent code.
func MapTdwgToIso2(codes []string, validWorldIso map[int]bool) ([]string, string) {
	var iso2List []string
	for _, code := range codes {
		t, ok := tdwgToIso[code]
		if !ok {
			continue
		}
		if iso2, ok := numericToIso2[t.ISO]; ok {
			iso2List = append(iso2List, iso2)
		}
	}
	return FilterValidIso2(iso2List, validWorldIso)
}

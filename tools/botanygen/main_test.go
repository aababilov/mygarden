package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestMakeSlugAndHybridNorm(t *testing.T) {
	if got := makeSlug("Dicksonia antarctica"); got != "dicksonia-antarctica" {
		t.Fatalf("unexpected slug: %q", got)
	}
	if got := makeSlug("Citrus × sinensis"); got != "citrus-sinensis" {
		t.Fatalf("unexpected hybrid slug: %q", got)
	}
	if got := normalizeHybridName("Citrus × sinensis"); got != "Citrus sinensis" {
		t.Fatalf("unexpected normalized hybrid: %q", got)
	}
}

func TestMapTdwgToIsoAgainstWorldMap(t *testing.T) {
	valid, err := loadWorldMapIso("../../public/data/world-map.json")
	if err != nil {
		t.Fatalf("failed loading world-map.json: %v", err)
	}
	if !IsValidWorldIso2("AU", valid) || !IsValidWorldIso2("BR", valid) || !IsValidWorldIso2("MX", valid) || !IsValidWorldIso2("SS", valid) {
		t.Fatalf("expected AU, BR, MX, SS in world-map.json")
	}

	codes, cont := MapTdwgToIso2([]string{"NSW", "VIC", "TAS"}, valid)
	if cont != "OC" || len(codes) != 1 || codes[0] != "AU" {
		t.Fatalf("unexpected Australia mapping: codes=%v cont=%q", codes, cont)
	}

	if wauC, wauCont := MapTdwgToIso2([]string{"WAU"}, valid); wauCont != "OC" || !reflect.DeepEqual(wauC, []string{"AU"}) {
		t.Fatalf("unexpected WAU mapping: codes=%v cont=%q", wauC, wauCont)
	}
	if wasC, wasCont := MapTdwgToIso2([]string{"WAS"}, valid); wasCont != "NA" || !reflect.DeepEqual(wasC, []string{"US"}) {
		t.Fatalf("unexpected WAS mapping: codes=%v cont=%q", wasC, wasCont)
	}
	if cmnC, cmnCont := MapTdwgToIso2([]string{"CMN"}, valid); cmnCont != "AF" || !reflect.DeepEqual(cmnC, []string{"CM"}) {
		t.Fatalf("unexpected CMN mapping: codes=%v cont=%q", cmnC, cmnCont)
	}

	saCodes, saCont := MapTdwgToIso2([]string{"BZS", "PAR", "AGE"}, valid)
	if saCont != "SA" || len(saCodes) != 3 {
		t.Fatalf("unexpected SA mapping: codes=%v cont=%q", saCodes, saCont)
	}

	iso2Codes, iso2Cont := FilterValidIso2([]string{"AU", "NZ"}, valid)
	if iso2Cont != "OC" || len(iso2Codes) != 2 || iso2Codes[0] != "AU" || iso2Codes[1] != "NZ" {
		t.Fatalf("unexpected ISO2 mapping: codes=%v cont=%q", iso2Codes, iso2Cont)
	}

	if got := capitalizeFirst("диксония антарктическая"); got != "Диксония антарктическая" {
		t.Fatalf("unexpected capitalizeFirst: %q", got)
	}
	if isLikelyLatinText("Диксония антарктическая", "Dicksonia antarctica") {
		t.Fatalf("expected Cyrillic label to not be marked latin")
	}
}

func TestSelectDiverseSeeds(t *testing.T) {
	seeds := []SeedEntry{
		{Query: "A1", Category: "fern-palm"},
		{Query: "A2", Category: "fern-palm"},
		{Query: "B1", Category: "citrus-fruit"},
		{Query: "C1", Category: "herb-edible"},
		{Query: "D1", Category: "balcony-flower"},
	}
	got := selectDiverseSeeds(seeds, 4)
	if len(got) != 4 {
		t.Fatalf("expected 4 seeds, got %d", len(got))
	}
	seenCats := map[string]bool{}
	for _, s := range got {
		seenCats[s.Category] = true
	}
	if len(seenCats) != 4 {
		t.Fatalf("expected 4 distinct categories, got %v", seenCats)
	}
}

func TestLoadWcvpIndexAndEnrich(t *testing.T) {
	tmp := t.TempDir()
	wcvpDir := filepath.Join(tmp, "wcvp")
	if err := os.MkdirAll(wcvpDir, 0o755); err != nil {
		t.Fatal(err)
	}

	namesCSV := "plant_name_id|taxon_rank|taxon_status|taxon_name|accepted_plant_name_id|powo_id\r\n" +
		"3146522|Species|Accepted|Dicksonia antarctica|3146522|17082540-1\r\n" +
		"3160365|Species|Synonym|Dicksonia antarctica|9999999|17082550-1\r\n" +
		"2724361|Species|Synonym|Citrus × sinensis|3287406|772052-1\r\n" +
		"3287406|Species|Accepted|Citrus × aurantium|3287406|60454759-2\r\n" +
		"2724178|Species|Accepted|Citrus × limon|2724178|60454758-2\r\n"

	distCSV := "plant_locality_id|plant_name_id|area_code_l3|area|introduced|extinct|location_doubtful\r\n" +
		"1|3146522|NSW|New South Wales|0|0|0\r\n" +
		"2|3146522|VIC|Victoria|0|0|0\r\n" +
		"3|3146522|TAS|Tasmania|0|0|0\r\n" +
		"4|3146522|NZN|North Island|1|0|0\r\n" +
		"5|3146522|GRB|Great Britain|1|0|0\r\n" +
		"6|3146522|CPP|Cape Provinces|0|1|0\r\n" +
		"7|3146522|SPA|Spain|0|0|1\r\n" +
		"8|9999999|CPP|Cape Provinces|0|0|0\r\n" +
		"9|3287406|CHS|China Southeast|0|0|0\r\n" +
		"10|3287406|VIE|Vietnam|0|0|0\r\n"

	if err := os.WriteFile(filepath.Join(wcvpDir, "wcvp_names.csv"), []byte(namesCSV), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(wcvpDir, "wcvp_distribution.csv"), []byte(distCSV), 0o644); err != nil {
		t.Fatal(err)
	}

	idx, err := loadWcvpIndex(wcvpDir, []string{"Dicksonia antarctica", "Citrus × sinensis", "Citrus × limon"})
	if err != nil {
		t.Fatalf("loadWcvpIndex failed: %v", err)
	}

	dicksonia, ok := idx.Lookup("Dicksonia antarctica")
	if !ok {
		t.Fatalf("expected Dicksonia antarctica match")
	}
	if dicksonia.PowoID != "urn:lsid:ipni.org:names:17082540-1" {
		t.Fatalf("expected accepted PowoID for Dicksonia antarctica, got %q", dicksonia.PowoID)
	}
	if !reflect.DeepEqual(dicksonia.NativeTDWG, []string{"NSW", "TAS", "VIC"}) {
		t.Fatalf("unexpected TDWG codes (expected introduced/extinct/doubtful filtered): %v", dicksonia.NativeTDWG)
	}

	orange, ok := idx.Lookup("Citrus × sinensis")
	if !ok {
		t.Fatalf("expected Citrus × sinensis synonym match")
	}
	if orange.PlantNameID != "3287406" || !reflect.DeepEqual(orange.NativeTDWG, []string{"CHS", "VIE"}) {
		t.Fatalf("expected synonym to resolve to accepted dist ID 3287406: %+v", orange)
	}

	inJSONPath := filepath.Join(tmp, "botanical-db.json")
	inputSpecies := []BotanicalSpecies{
		{
			ID:             "dicksonia-antarctica",
			ScientificName: "Dicksonia antarctica",
			Family:         "Dicksoniaceae",
			Ru:             "Диксония антарктическая",
			En:             "Soft Tree Fern",
			Category:       "fern-palm",
			Origin: Origin{
				RegionRu:     "Восточная Австралия",
				RegionEn:     "Eastern Australia",
				Continent:    "OC",
				CountriesIso: []string{"NZ"},
			},
			BloomMonthsNorth: []int{},
			FeedMonthsNorth:  []int{4, 6},
			Sun:              1,
			Water:            3,
			Iv:               [2]float64{2, 5},
			Provenance: Provenance{
				GbifKey:    7498955,
				GbifStatus: "ACCEPTED",
				WikidataId: "Q630002",
				WikiRuUrl:  "https://ru.wikipedia.org/wiki/test",
				CareSource: "baseline",
				VerifiedAt: "2026-12-04",
			},
		},
		{
			ID:             "citrus-limon",
			ScientificName: "Citrus × limon",
			Family:         "Rutaceae",
			Ru:             "Лимон",
			En:             "Lemon",
			Category:       "citrus-fruit",
			Origin: Origin{
				RegionRu:     "Северо-Восточная Индия и Китай",
				RegionEn:     "Northeastern India and China",
				Continent:    "AS",
				CountriesIso: []string{"IN", "CN", "MM"},
			},
			BloomMonthsNorth: []int{3, 4},
			FeedMonthsNorth:  []int{3, 5},
			Sun:              3,
			Water:            2,
			Iv:               [2]float64{3, 7},
			Provenance: Provenance{
				GbifKey:    7647136,
				GbifStatus: "ACCEPTED",
				WikidataId: "Q500",
				CareSource: "baseline",
				VerifiedAt: "2026-12-04",
			},
		},
	}
	encoded, err := json.MarshalIndent(inputSpecies, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(inJSONPath, encoded, 0o644); err != nil {
		t.Fatal(err)
	}

	outJSONPath := filepath.Join(tmp, "enriched.json")
	if err := enrichWithWcvp(inJSONPath, outJSONPath, "../../public/data/world-map.json", wcvpDir); err != nil {
		t.Fatalf("enrichWithWcvp failed: %v", err)
	}

	enrichedRaw, err := os.ReadFile(outJSONPath)
	if err != nil {
		t.Fatal(err)
	}
	var outSpecies []BotanicalSpecies
	if err := json.Unmarshal(enrichedRaw, &outSpecies); err != nil {
		t.Fatal(err)
	}
	if len(outSpecies) != 2 {
		t.Fatalf("expected 2 species, got %d", len(outSpecies))
	}

	sp0 := outSpecies[0]
	if sp0.Provenance.PowoId != "urn:lsid:ipni.org:names:17082540-1" {
		t.Fatalf("unexpected enriched PowoId: %q", sp0.Provenance.PowoId)
	}
	if !reflect.DeepEqual(sp0.Origin.CountriesIso, []string{"AU"}) || sp0.Origin.Continent != "OC" {
		t.Fatalf("expected AU/OC for Dicksonia antarctica, got %+v", sp0.Origin)
	}
	if sp0.Ru != "Диксония антарктическая" || sp0.Provenance.WikidataId != "Q630002" || sp0.Provenance.WikiRuUrl != "https://ru.wikipedia.org/wiki/test" {
		t.Fatalf("expected Wikidata/Wikipedia/Ru fields untouched, got %+v", sp0)
	}

	sp1 := outSpecies[1]
	if sp1.Provenance.PowoId != "urn:lsid:ipni.org:names:60454758-2" {
		t.Fatalf("unexpected Citrus limon PowoId: %q", sp1.Provenance.PowoId)
	}
	if !reflect.DeepEqual(sp1.Origin.CountriesIso, []string{"IN", "CN", "MM"}) || sp1.Origin.Continent != "AS" {
		t.Fatalf("expected cultigen fallback origin preserved, got %+v", sp1.Origin)
	}
}

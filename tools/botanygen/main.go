package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode"
)

type CareHints struct {
	Light string `json:"light"`
	Water string `json:"water"`
	Fert  string `json:"fert"`
	Bloom string `json:"bloom"`
}

type Origin struct {
	RegionRu     string   `json:"regionRu"`
	RegionEn     string   `json:"regionEn"`
	Continent    string   `json:"continent"`
	CountriesIso []string `json:"countriesIso"`
}

type Provenance struct {
	GbifKey           int      `json:"gbifKey"`
	GbifStatus        string   `json:"gbifStatus"`
	PowoId            string   `json:"powoId,omitempty"`
	PowoNativeRegions []string `json:"powoNativeRegions,omitempty"`
	WikidataId        string   `json:"wikidataId,omitempty"`
	WikiRuUrl         string   `json:"wikiRuUrl,omitempty"`
	CareSource        string   `json:"careSource"`
	VerifiedAt        string   `json:"verifiedAt"`
}

type Classification struct {
	Kingdom string `json:"kingdom,omitempty"`
	Phylum  string `json:"phylum,omitempty"`
	Class   string `json:"class,omitempty"`
	Order   string `json:"order,omitempty"`
	Family  string `json:"family,omitempty"`
	Genus   string `json:"genus,omitempty"`
	Species string `json:"species,omitempty"`
}

type BotanicalSpecies struct {
	ID               string         `json:"id"`
	ScientificName   string         `json:"scientificName"`
	Synonyms         []string       `json:"synonyms,omitempty"`
	Family           string         `json:"family"`
	Classification   Classification `json:"classification"`
	Ru               string         `json:"ru"`
	En               string     `json:"en"`
	Aliases          []string   `json:"aliases,omitempty"`
	Category         string     `json:"category"`
	Origin           Origin     `json:"origin"`
	BloomMonthsNorth []int      `json:"bloomMonthsNorth"`
	FeedMonthsNorth  []int      `json:"feedMonthsNorth"`
	IsNonFlowering   bool       `json:"isNonFlowering,omitempty"`
	Sun              int        `json:"sun"`
	Water            int        `json:"water"`
	Mist             bool       `json:"mist,omitempty"`
	Iv               [2]float64 `json:"iv"`
	IndoorSuitable   bool       `json:"indoorSuitable"`
	MinTempC         float64    `json:"minTempC"`
	Toxicity         string     `json:"toxicity,omitempty"`
	CareHints        CareHints  `json:"careHints"`
	CommonPests      []string   `json:"commonPests"`
	Provenance       Provenance `json:"provenance"`
}

type SeedEntry struct {
	Query                string     `json:"query"`
	Category             string     `json:"category"`
	RuFallback           string     `json:"ruFallback"`
	EnFallback           string     `json:"enFallback"`
	Aliases              []string   `json:"aliases,omitempty"`
	BloomMonthsNorth     []int      `json:"bloomMonthsNorth"`
	FeedMonthsNorth      []int      `json:"feedMonthsNorth,omitempty"`
	IsNonFlowering       bool       `json:"isNonFlowering,omitempty"`
	Sun                  int        `json:"sun"`
	Water                int        `json:"water"`
	Mist                 bool       `json:"mist,omitempty"`
	Iv                   [2]float64 `json:"iv"`
	IndoorSuitable       *bool      `json:"indoorSuitable,omitempty"`
	MinTempC             float64    `json:"minTempC"`
	Toxicity             string     `json:"toxicity,omitempty"`
	RegionRuFallback     string     `json:"regionRuFallback"`
	RegionEnFallback     string     `json:"regionEnFallback"`
	ContinentFallback    string     `json:"continentFallback"`
	CountriesIsoFallback []string   `json:"countriesIsoFallback"`
	CommonPests          []string   `json:"commonPests,omitempty"`
}

type categoryBaseline struct {
	Feed   []int
	Indoor bool
	Care   CareHints
	Pests  []string
}

var categoryBaselines = map[string]categoryBaseline{
	"balcony-flower": {
		Feed:   []int{4, 5, 6, 7, 8},
		Indoor: false,
		Care: CareHints{
			Light: "Яркое солнце или лёгкая полутень; больше солнца — обильнее цветение.",
			Water: "Регулярный полив после подсыхания верхних 2 см грунта без застоя в поддоне.",
			Fert:  "Удобрение для цветущих раз в 2 недели в период активной бутонизации.",
			Bloom: "Обильное цветение с поздней весны до ранней осени; удаляйте отцветшие бутоны.",
		},
		Pests: []string{"Тля", "Белокрылка", "Паутинный клещ", "Мучнистая роса"},
	},
	"indoor-foliage": {
		Feed:   []int{4, 5, 6, 7, 8},
		Indoor: true,
		Care: CareHints{
			Light: "Яркий рассеянный свет вдали от палящего полуденного солнца.",
			Water: "Умеренный полив после просыхания верхних 3–4 см субстрата; зимой реже.",
			Fert:  "Подкормка для декоративно-лиственных весной и летом в половинной дозе.",
			Bloom: "В комнатных условиях выращивается ради листвы; цветёт редко.",
		},
		Pests: []string{"Паутинный клещ", "Трипсы", "Мучнистый червец", "Корневая гниль от перелива"},
	},
	"herb-edible": {
		Feed:   []int{4, 6, 8},
		Indoor: true,
		Care: CareHints{
			Light: "Максимум яркого света (4–6 часов солнца в день) для аромата и компактного роста.",
			Water: "Равномерная влажность без пересушки кома и без застоя воды.",
			Fert:  "Слабый раствор органического удобрения для зелени раз в месяц.",
			Bloom: "Прищипывайте цветоносы, если выращиваете ради густой ароматной зелени.",
		},
		Pests: []string{"Тля", "Белокрылка", "Паутинный клещ"},
	},
	"citrus-fruit": {
		Feed:   []int{3, 5, 7, 9},
		Indoor: true,
		Care: CareHints{
			Light: "Максимально солнечное место; притеняйте только молодые приросты в сильную жару.",
			Water: "Обильный полив после подсыхания верхних 3 см почвы; не допускайте пересыхания или болота.",
			Fert:  "Специальное удобрение для цитрусовых и плодовых с железом и микроэлементами.",
			Bloom: "Ароматное весеннее цветение с последующим завязыванием плодов.",
		},
		Pests: []string{"Щитовка", "Паутинный клещ", "Белокрылка", "Хлороз листьев"},
	},
	"succulent-cactus": {
		Feed:   []int{5, 7},
		Indoor: true,
		Care: CareHints{
			Light: "Яркое прямое солнце; при нехватке света побеги вытягиваются.",
			Water: "Редкий полив только после полного просыхания грунта; зимой почти сухо.",
			Fert:  "Удобрение для кактусов и суккулентов в половинной дозе 1–2 раза за сезон.",
			Bloom: "Цветёт при хорошем освещении и прохладной сухой зимовке.",
		},
		Pests: []string{"Мучнистый червец", "Корневой червец", "Гниль основания от перелива"},
	},
	"fern-palm": {
		Feed:   []int{4, 6, 8},
		Indoor: true,
		Care: CareHints{
			Light: "Полутень или мягкий рассеянный свет; прямое полуденное солнце обжигает вайи/листья.",
			Water: "Постоянная умеренная влажность грунта и повышенная влажность воздуха.",
			Fert:  "Слабая концентрация удобрения (1/4–1/2 дозы), избегать засоления субстрата.",
			Bloom: "Декоративно-лиственное или споровое растение.",
		},
		Pests: []string{"Паутинный клещ", "Мучнистый червец", "Щитовка", "Сухие кончики от сухого воздуха"},
	},
	"climber-shrub": {
		Feed:   []int{4, 6, 8},
		Indoor: false,
		Care: CareHints{
			Light: "Солнечное или светлое защищённое от сильного ветра место с опорой.",
			Water: "Регулярный полив в жару; глубокий пролив кома после подсыхания верхнего слоя.",
			Fert:  "Калийно-фосфорные подкормки весной и летом для закладки бутонов.",
			Bloom: "Длительное цветение в тёплый сезон; формирующая обрезка после волны цветения.",
		},
		Pests: []string{"Белокрылка", "Тля", "Паутинный клещ"},
	},
	"orchid-epiphyte": {
		Feed:   []int{4, 6, 8, 10},
		Indoor: true,
		Care: CareHints{
			Light: "Яркий рассеянный свет без прямых обжигающих лучей.",
			Water: "Полив замачиванием или проливом коры после просыхания корней (серебристый оттенок).",
			Fert:  "Слабое удобрение для орхидей и эпифитов через каждые 2–3 полива в период роста.",
			Bloom: "Выпускает цветоносы при небольшом перепаде дневных и ночных температур.",
		},
		Pests: []string{"Мучнистый червец", "Щитовка", "Трипсы", "Гниль корней"},
	},
}

type worldMapFile struct {
	World map[string]json.RawMessage `json:"world"`
}

type gbifMatchResp struct {
	UsageKey         int    `json:"usageKey"`
	AcceptedUsageKey int    `json:"acceptedUsageKey"`
	ScientificName   string `json:"scientificName"`
	CanonicalName    string `json:"canonicalName"`
	Status           string `json:"status"`
	MatchType        string `json:"matchType"`
	Kingdom          string `json:"kingdom"`
	Phylum           string `json:"phylum"`
	Class            string `json:"class"`
	Order            string `json:"order"`
	Family           string `json:"family"`
	Genus            string `json:"genus"`
	Species          string `json:"species"`
	Rank             string `json:"rank"`
}

type gbifSpeciesResp struct {
	Key             int    `json:"key"`
	ScientificName  string `json:"scientificName"`
	CanonicalName   string `json:"canonicalName"`
	Kingdom         string `json:"kingdom"`
	Phylum          string `json:"phylum"`
	Class           string `json:"class"`
	Order           string `json:"order"`
	Family          string `json:"family"`
	Genus           string `json:"genus"`
	Species         string `json:"species"`
	TaxonomicStatus string `json:"taxonomicStatus"`
}

type gbifDistResp struct {
	Results []struct {
		Country             string `json:"country"`
		EstablishmentMeans  string `json:"establishmentMeans"`
	} `json:"results"`
}

type wikidataSparqlResp struct {
	Results struct {
		Bindings []map[string]struct {
			Value string `json:"value"`
		} `json:"bindings"`
	} `json:"results"`
}

type wikidataInfo struct {
	QID       string
	RuLabel   string
	EnLabel   string
	WikiRuURL string
}

type httpStatusError struct {
	Code int
	URL  string
	Body string
}

func (e *httpStatusError) Error() string {
	return fmt.Sprintf("HTTP %d from %s: %s", e.Code, e.URL, e.Body)
}

type groundingClient struct {
	http     *http.Client
	cacheDir string
	cacheMu  sync.Mutex
}

func newGroundingClient(cacheDir string) *groundingClient {
	return &groundingClient{
		http:     &http.Client{Timeout: 10 * time.Second},
		cacheDir: cacheDir,
	}
}

func (c *groundingClient) cachedRequest(cacheKey string, fetchFn func() ([]byte, error)) ([]byte, error) {
	sum := sha256.Sum256([]byte(cacheKey))
	path := filepath.Join(c.cacheDir, hex.EncodeToString(sum[:])+".json")

	c.cacheMu.Lock()
	if raw, err := os.ReadFile(path); err == nil {
		c.cacheMu.Unlock()
		return raw, nil
	}
	c.cacheMu.Unlock()

	var body []byte
	var lastErr error
	for attempt := 0; attempt < 2; attempt++ {
		if attempt > 0 {
			time.Sleep(600 * time.Millisecond)
		}
		body, lastErr = fetchFn()
		if lastErr == nil {
			break
		}
		var statusErr *httpStatusError
		if errors.As(lastErr, &statusErr) {
			// Do not retry deterministic 4xx errors other than 429
			if statusErr.Code >= 400 && statusErr.Code < 500 && statusErr.Code != http.StatusTooManyRequests {
				break
			}
		}
	}
	if lastErr != nil {
		return nil, lastErr
	}

	c.cacheMu.Lock()
	_ = os.MkdirAll(c.cacheDir, 0o755)
	_ = os.WriteFile(path, body, 0o644)
	c.cacheMu.Unlock()
	return body, nil
}

func (c *groundingClient) getJSON(reqURL string, headers map[string]string) ([]byte, error) {
	return c.cachedRequest("GET:"+reqURL, func() ([]byte, error) {
		req, err := http.NewRequest(http.MethodGet, reqURL, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("User-Agent", "MyGardenBotanyGen/1.0 (https://github.com/aababilov/mygarden)")
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		resp, err := c.http.Do(req)
		if err != nil {
			return nil, err
		}
		defer resp.Body.Close()
		b, err := io.ReadAll(resp.Body)
		if err != nil {
			return nil, err
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			bodyPreview := strings.TrimSpace(string(b))
			if len(bodyPreview) > 160 {
				bodyPreview = bodyPreview[:160]
			}
			return nil, &httpStatusError{Code: resp.StatusCode, URL: reqURL, Body: bodyPreview}
		}
		return b, nil
	})
}

func (c *groundingClient) postFormJSON(reqURL string, form url.Values, headers map[string]string) ([]byte, error) {
	encoded := form.Encode()
	return c.cachedRequest("POST:"+reqURL+":"+encoded, func() ([]byte, error) {
		req, err := http.NewRequest(http.MethodPost, reqURL, strings.NewReader(encoded))
		if err != nil {
			return nil, err
		}
		req.Header.Set("User-Agent", "MyGardenBotanyGen/1.0 (https://github.com/aababilov/mygarden)")
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		resp, err := c.http.Do(req)
		if err != nil {
			return nil, err
		}
		defer resp.Body.Close()
		b, err := io.ReadAll(resp.Body)
		if err != nil {
			return nil, err
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			bodyPreview := strings.TrimSpace(string(b))
			if len(bodyPreview) > 160 {
				bodyPreview = bodyPreview[:160]
			}
			return nil, &httpStatusError{Code: resp.StatusCode, URL: reqURL, Body: bodyPreview}
		}
		return b, nil
	})
}

var nonSlugRe = regexp.MustCompile(`[^a-z0-9]+`)

func makeSlug(name string) string {
	s := strings.ToLower(name)
	s = strings.ReplaceAll(s, "×", "")
	s = nonSlugRe.ReplaceAllString(s, "-")
	return strings.Trim(s, "-")
}

func normalizeHybridName(name string) string {
	s := strings.ReplaceAll(name, "×", " ")
	return strings.Join(strings.Fields(s), " ")
}

func resolveGbif(c *groundingClient, queryName string) (gbifKey int, acceptedCanonical string, matchCanonical string, cls Classification, status string, synonyms []string, err error) {
	tryMatch := func(name string) (gbifMatchResp, error) {
		u := "https://api.gbif.org/v1/species/match?kingdom=Plantae&name=" + url.QueryEscape(name)
		b, err := c.getJSON(u, nil)
		if err != nil {
			return gbifMatchResp{}, err
		}
		var m gbifMatchResp
		if err := json.Unmarshal(b, &m); err != nil {
			return gbifMatchResp{}, err
		}
		return m, nil
	}

	m, err := tryMatch(queryName)
	if err != nil {
		return 0, "", "", Classification{}, "", nil, err
	}
	if (m.MatchType == "NONE" || m.UsageKey == 0) && strings.Contains(queryName, "×") {
		m, err = tryMatch(normalizeHybridName(queryName))
		if err != nil {
			return 0, "", "", Classification{}, "", nil, err
		}
	}
	if m.MatchType == "NONE" || m.UsageKey == 0 {
		return 0, "", "", Classification{}, "", nil, fmt.Errorf("GBIF match NONE for %q", queryName)
	}

	synSet := map[string]bool{}
	matchCanon := strings.TrimSpace(m.CanonicalName)
	if matchCanon == "" {
		matchCanon = queryName
	}
	accCanon := matchCanon
	cls = Classification{
		Kingdom: strings.TrimSpace(m.Kingdom),
		Phylum:  strings.TrimSpace(m.Phylum),
		Class:   strings.TrimSpace(m.Class),
		Order:   strings.TrimSpace(m.Order),
		Family:  strings.TrimSpace(m.Family),
		Genus:   strings.TrimSpace(m.Genus),
		Species: strings.TrimSpace(m.Species),
	}
	stat := strings.TrimSpace(m.Status)
	key := m.UsageKey

	if strings.HasPrefix(stat, "SYNONYM") && m.AcceptedUsageKey > 0 {
		synSet[matchCanon] = true
		synSet[queryName] = true
		u := fmt.Sprintf("https://api.gbif.org/v1/species/%d", m.AcceptedUsageKey)
		b, err := c.getJSON(u, nil)
		if err == nil {
			var acc gbifSpeciesResp
			if json.Unmarshal(b, &acc) == nil && acc.Key > 0 {
				key = acc.Key
				if acc.CanonicalName != "" {
					accCanon = strings.TrimSpace(acc.CanonicalName)
				}
				if acc.Kingdom != "" {
					cls.Kingdom = strings.TrimSpace(acc.Kingdom)
				}
				if acc.Phylum != "" {
					cls.Phylum = strings.TrimSpace(acc.Phylum)
				}
				if acc.Class != "" {
					cls.Class = strings.TrimSpace(acc.Class)
				}
				if acc.Order != "" {
					cls.Order = strings.TrimSpace(acc.Order)
				}
				if acc.Family != "" {
					cls.Family = strings.TrimSpace(acc.Family)
				}
				if acc.Genus != "" {
					cls.Genus = strings.TrimSpace(acc.Genus)
				}
				if acc.Species != "" {
					cls.Species = strings.TrimSpace(acc.Species)
				}
				if acc.TaxonomicStatus != "" {
					stat = strings.TrimSpace(acc.TaxonomicStatus)
				}
			}
		}
	}

	if strings.Contains(queryName, "×") && !strings.Contains(accCanon, "×") {
		if strings.EqualFold(normalizeHybridName(accCanon), normalizeHybridName(queryName)) {
			accCanon = queryName
		}
	}
	if cls.Species == "" {
		cls.Species = accCanon
	}

	var syns []string
	for s := range synSet {
		if !strings.EqualFold(normalizeHybridName(s), normalizeHybridName(accCanon)) {
			syns = append(syns, s)
		}
	}
	sort.Strings(syns)
	return key, accCanon, matchCanon, cls, stat, syns, nil
}

func resolveGbifDistributions(c *groundingClient, gbifKey int, validWorldIso map[int]bool) ([]string, string) {
	u := fmt.Sprintf("https://api.gbif.org/v1/species/%d/distributions?limit=100", gbifKey)
	b, err := c.getJSON(u, nil)
	if err != nil {
		return nil, ""
	}
	var dr gbifDistResp
	if json.Unmarshal(b, &dr) != nil || len(dr.Results) == 0 {
		return nil, ""
	}
	var nativeIso2 []string
	for _, r := range dr.Results {
		if r.Country == "" {
			continue
		}
		em := strings.ToUpper(strings.TrimSpace(r.EstablishmentMeans))
		if em == "NATIVE" || em == "ENDEMIC" {
			nativeIso2 = append(nativeIso2, strings.ToUpper(r.Country))
		}
	}
	if len(nativeIso2) == 0 {
		return nil, ""
	}
	return FilterValidIso2(nativeIso2, validWorldIso)
}

func resolveWikidataBatch(c *groundingClient, items []struct {
	GbifKey       int
	CanonicalName string
}) (byGbif map[int]wikidataInfo, byName map[string]wikidataInfo) {
	byGbif = map[int]wikidataInfo{}
	byName = map[string]wikidataInfo{}
	if len(items) == 0 {
		return byGbif, byName
	}

	const batchSize = 35
	totalBatches := (len(items) + batchSize - 1) / batchSize
	for start := 0; start < len(items); start += batchSize {
		end := start + batchSize
		if end > len(items) {
			end = len(items)
		}
		batchNum := start/batchSize + 1
		fmt.Printf("[stage 2/3] Wikidata SPARQL batch %d/%d...\n", batchNum, totalBatches)
		chunk := items[start:end]

		var gbifVals []string
		var nameVals []string
		for _, it := range chunk {
			gbifVals = append(gbifVals, fmt.Sprintf("%q", strconv.Itoa(it.GbifKey)))
			nameVals = append(nameVals, fmt.Sprintf("%q", it.CanonicalName))
			clean := normalizeHybridName(it.CanonicalName)
			if clean != it.CanonicalName {
				nameVals = append(nameVals, fmt.Sprintf("%q", clean))
			}
		}

		sparql := fmt.Sprintf(`
SELECT ?item ?gbif ?taxonName ?ruLabel ?enLabel ?ruWiki WHERE {
  {
    VALUES ?gbif { %s }
    ?item wdt:P846 ?gbif .
  } UNION {
    VALUES ?taxonName { %s }
    ?item wdt:P225 ?taxonName .
  }
  OPTIONAL { ?item rdfs:label ?ruLabel . FILTER(LANG(?ruLabel) = "ru") }
  OPTIONAL { ?item rdfs:label ?enLabel . FILTER(LANG(?enLabel) = "en") }
  OPTIONAL {
    ?ruWiki schema:about ?item ;
            schema:isPartOf <https://ru.wikipedia.org/> .
  }
}`, strings.Join(gbifVals, " "), strings.Join(nameVals, " "))

		form := url.Values{}
		form.Set("query", sparql)
		b, err := c.postFormJSON("https://query.wikidata.org/sparql", form, map[string]string{
			"Accept": "application/sparql-results+json",
		})
		if err != nil {
			fmt.Fprintf(os.Stderr, "[wikidata] batch %d/%d warning: %v\n", batchNum, totalBatches, err)
			continue
		}

		var res wikidataSparqlResp
		if err := json.Unmarshal(b, &res); err != nil {
			continue
		}
		for _, row := range res.Results.Bindings {
			itemURI := row["item"].Value
			qid := itemURI
			if idx := strings.LastIndex(itemURI, "/"); idx >= 0 {
				qid = itemURI[idx+1:]
			}
			info := wikidataInfo{
				QID:       qid,
				RuLabel:   row["ruLabel"].Value,
				EnLabel:   row["enLabel"].Value,
				WikiRuURL: row["ruWiki"].Value,
			}
			if gStr := row["gbif"].Value; gStr != "" {
				if gk, err := strconv.Atoi(gStr); err == nil && gk > 0 {
					byGbif[gk] = mergeWdInfo(byGbif[gk], info)
				}
			}
			if tn := row["taxonName"].Value; tn != "" {
				norm := strings.ToLower(normalizeHybridName(tn))
				byName[norm] = mergeWdInfo(byName[norm], info)
			}
		}
	}
	return byGbif, byName
}

func mergeWdInfo(prev, next wikidataInfo) wikidataInfo {
	if prev.QID == "" {
		return next
	}
	if prev.RuLabel == "" {
		prev.RuLabel = next.RuLabel
	}
	if prev.EnLabel == "" {
		prev.EnLabel = next.EnLabel
	}
	if prev.WikiRuURL == "" {
		prev.WikiRuURL = next.WikiRuURL
	}
	return prev
}

func capitalizeFirst(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	runes := []rune(s)
	runes[0] = unicode.ToUpper(runes[0])
	return string(runes)
}

func isLikelyLatinText(s, canonical string) bool {
	if s == "" {
		return true
	}
	if strings.EqualFold(normalizeHybridName(s), normalizeHybridName(canonical)) {
		return true
	}
	for _, r := range s {
		if (r >= 'А' && r <= 'я') || r == 'Ё' || r == 'ё' {
			return false
		}
	}
	return true
}

func loadWorldMapIso(path string) (map[int]bool, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var wm worldMapFile
	if err := json.Unmarshal(b, &wm); err != nil {
		return nil, err
	}
	valid := make(map[int]bool, len(wm.World))
	for k := range wm.World {
		if id, err := strconv.Atoi(k); err == nil && id > 0 {
			valid[id] = true
		}
	}
	return valid, nil
}

func selectDiverseSeeds(seeds []SeedEntry, limit int) []SeedEntry {
	if limit <= 0 || limit >= len(seeds) {
		return seeds
	}
	buckets := map[string][]SeedEntry{}
	var order []string
	for _, s := range seeds {
		if _, ok := buckets[s.Category]; !ok {
			order = append(order, s.Category)
		}
		buckets[s.Category] = append(buckets[s.Category], s)
	}
	out := make([]SeedEntry, 0, limit)
	idx := 0
	for len(out) < limit {
		added := false
		for _, cat := range order {
			list := buckets[cat]
			if idx < len(list) {
				out = append(out, list[idx])
				added = true
				if len(out) == limit {
					break
				}
			}
		}
		if !added {
			break
		}
		idx++
	}
	return out
}

func trimRegions(regions []string, max int) []string {
	if len(regions) > max {
		return regions[:max]
	}
	return regions
}

func run(seedsPath, worldMapPath, outPath, cacheDir, wcvpDir string, workers, limit int) error {
	seedsRaw, err := os.ReadFile(seedsPath)
	if err != nil {
		return fmt.Errorf("read seeds: %w", err)
	}
	var seeds []SeedEntry
	if err := json.Unmarshal(seedsRaw, &seeds); err != nil {
		return fmt.Errorf("parse seeds: %w", err)
	}
	seeds = selectDiverseSeeds(seeds, limit)
	validWorldIso, err := loadWorldMapIso(worldMapPath)
	if err != nil {
		return fmt.Errorf("read world-map: %w", err)
	}

	if workers < 1 {
		workers = 1
	}
	fmt.Printf("[botanygen] grounding %d seeds with %d workers (cache: %s)\n", len(seeds), workers, cacheDir)

	client := newGroundingClient(cacheDir)
	verifiedAt := time.Now().UTC().Format("2006-01-02")

	type resolvedSeed struct {
		idx            int
		seed           SeedEntry
		gbifKey        int
		gbifStatus     string
		canonical      string
		matchCanon     string
		classification Classification
		synonyms       []string
		powoID         string
		powoRegions    []string
		powoIso        []string
		powoCont       string
		gbifIso        []string
		gbifCont       string
		err            error
	}

	jobs := make(chan int, len(seeds))
	results := make([]resolvedSeed, len(seeds))
	var completed atomic.Int64

	var wg sync.WaitGroup
	for w := 0; w < workers; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for idx := range jobs {
				seed := seeds[idx]
				gk, accCanon, matchCanon, cls, stat, syns, gErr := resolveGbif(client, seed.Query)
				if gErr != nil {
					results[idx] = resolvedSeed{idx: idx, seed: seed, err: gErr}
				} else {
					gIso, gCont := resolveGbifDistributions(client, gk, validWorldIso)
					results[idx] = resolvedSeed{
						idx:            idx,
						seed:           seed,
						gbifKey:        gk,
						gbifStatus:     stat,
						canonical:      accCanon,
						matchCanon:     matchCanon,
						classification: cls,
						synonyms:       syns,
						gbifIso:        gIso,
						gbifCont:       gCont,
					}
				}
				done := completed.Add(1)
				if done%10 == 0 || int(done) == len(seeds) {
					fmt.Printf("[stage 1/3] GBIF: %d/%d\n", done, len(seeds))
				}
			}
		}()
	}
	for i := range seeds {
		jobs <- i
	}
	close(jobs)
	wg.Wait()

	var errList []string
	var wdQueries []struct {
		GbifKey       int
		CanonicalName string
	}
	var wcvpTargets []string
	canonCounts := map[string]int{}
	for _, r := range results {
		if r.err != nil {
			errList = append(errList, fmt.Sprintf("%s: %v", r.seed.Query, r.err))
			continue
		}
		canonCounts[makeSlug(r.canonical)]++
		wdQueries = append(wdQueries, struct {
			GbifKey       int
			CanonicalName string
		}{r.gbifKey, r.canonical})
		if !strings.EqualFold(normalizeHybridName(r.seed.Query), normalizeHybridName(r.canonical)) {
			wdQueries = append(wdQueries, struct {
				GbifKey       int
				CanonicalName string
			}{r.gbifKey, r.seed.Query})
		}
		wcvpTargets = append(wcvpTargets, r.canonical, r.seed.Query)
		wcvpTargets = append(wcvpTargets, r.synonyms...)
	}
	if len(errList) > 0 {
		return errors.New("GBIF resolution failures:\n  " + strings.Join(errList, "\n  "))
	}

	if wcvpDir != "" {
		fmt.Printf("[stage 1.5/3] Loading local WCVP snapshot from %s...\n", wcvpDir)
		wcvpIdx, wErr := loadWcvpIndex(wcvpDir, wcvpTargets)
		if wErr != nil {
			return fmt.Errorf("load WCVP: %w", wErr)
		}
		for i := range results {
			r := &results[i]
			candidates := append([]string{r.canonical, r.seed.Query}, r.synonyms...)
			if rec, ok := wcvpIdx.Lookup(candidates...); ok {
				r.powoID = rec.PowoID
				r.powoRegions = rec.NativeRegions
				r.powoIso, r.powoCont = MapTdwgToIso2(rec.NativeTDWG, validWorldIso)
			}
		}
	}

	wdByGbif, wdByName := resolveWikidataBatch(client, wdQueries)

	fmt.Printf("[stage 3/3] Building and validating %s...\n", outPath)
	var out []BotanicalSpecies
	seenIds := map[string]bool{}
	seenSci := map[string]bool{}
	powoMatched := 0
	powoIsoUsed := 0
	gbifIsoUsed := 0
	wdMatched := 0

	for _, r := range results {
		seed := r.seed
		base, ok := categoryBaselines[seed.Category]
		if !ok {
			return fmt.Errorf("unknown category %q for %s", seed.Category, seed.Query)
		}

		displaySci := r.canonical
		gbifStatus := r.gbifStatus
		syns := r.synonyms

		// Preserve named horticultural hybrids (e.g. Citrus × sinensis, Citrus × limon, Citrus × paradisi)
		// or any canonical collision when GBIF lumps cultivated hybrids under one accepted key.
		isHortHybrid := strings.Contains(seed.Query, "×") &&
			!strings.EqualFold(normalizeHybridName(r.canonical), normalizeHybridName(seed.Query))
		if isHortHybrid || canonCounts[makeSlug(displaySci)] > 1 || seenIds[makeSlug(displaySci)] {
			displaySci = seed.Query
			if !strings.EqualFold(normalizeHybridName(r.canonical), normalizeHybridName(displaySci)) {
				syns = append(append([]string(nil), syns...), r.canonical)
			}
			gbifStatus = "HORTICULTURAL_HYBRID"
		}

		// Filter out self-references (e.g. displaySci or its ×-stripped variant appearing in syns)
		normDisplay := strings.ToLower(normalizeHybridName(displaySci))
		var cleanSyns []string
		seenSyn := map[string]bool{}
		for _, s := range syns {
			s = strings.TrimSpace(s)
			if s == "" || strings.EqualFold(s, displaySci) || strings.ToLower(normalizeHybridName(s)) == normDisplay {
				continue
			}
			if !seenSyn[s] {
				seenSyn[s] = true
				cleanSyns = append(cleanSyns, s)
			}
		}
		sort.Strings(cleanSyns)
		syns = cleanSyns

		id := makeSlug(displaySci)
		if seenIds[id] {
			return fmt.Errorf("duplicate canonical ID %q (from %q -> %q)", id, seed.Query, displaySci)
		}
		if seenSci[displaySci] {
			return fmt.Errorf("duplicate scientificName %q", displaySci)
		}
		seenIds[id] = true
		seenSci[displaySci] = true

		wd := wdByName[strings.ToLower(normalizeHybridName(displaySci))]
		if wd.QID == "" && strings.EqualFold(normalizeHybridName(displaySci), normalizeHybridName(r.canonical)) {
			wd = wdByGbif[r.gbifKey]
		}
		if wd.QID != "" {
			wdMatched++
		}

		ruName := seed.RuFallback
		enName := seed.EnFallback
		aliasSet := map[string]bool{}
		for _, a := range seed.Aliases {
			if a != "" {
				aliasSet[a] = true
			}
		}
		if wd.RuLabel != "" && !isLikelyLatinText(wd.RuLabel, displaySci) {
			groundedRu := capitalizeFirst(wd.RuLabel)
			if !strings.EqualFold(groundedRu, ruName) && ruName != "" {
				aliasSet[ruName] = true
			}
			ruName = groundedRu
		}
		if wd.EnLabel != "" && !strings.EqualFold(normalizeHybridName(wd.EnLabel), normalizeHybridName(displaySci)) {
			groundedEn := capitalizeFirst(wd.EnLabel)
			if !strings.EqualFold(groundedEn, enName) && enName != "" {
				aliasSet[enName] = true
			}
			enName = groundedEn
		}

		var aliases []string
		for a := range aliasSet {
			if !strings.EqualFold(a, ruName) && !strings.EqualFold(a, enName) {
				aliases = append(aliases, a)
			}
		}
		sort.Strings(aliases)

		countries := seed.CountriesIsoFallback
		continent := seed.ContinentFallback
		if r.powoID != "" {
			powoMatched++
		}
		if len(r.powoIso) > 0 {
			countries = r.powoIso
			if r.powoCont != "" {
				continent = r.powoCont
			}
			powoIsoUsed++
		} else if len(r.gbifIso) > 0 && len(r.gbifIso) <= 15 {
			// Use GBIF native country distribution when bounded (skip overly broad cosmopolitan records)
			countries = r.gbifIso
			if r.gbifCont != "" {
				continent = r.gbifCont
			}
			gbifIsoUsed++
		}

		var validCountries []string
		for _, cCode := range countries {
			cCode = strings.ToUpper(strings.TrimSpace(cCode))
			if IsValidWorldIso2(cCode, validWorldIso) {
				validCountries = append(validCountries, cCode)
			} else {
				return fmt.Errorf("invalid ISO alpha-2 code %q for %s", cCode, displaySci)
			}
		}

		feedMonths := seed.FeedMonthsNorth
		if len(feedMonths) == 0 {
			feedMonths = base.Feed
		}
		bloomMonths := seed.BloomMonthsNorth
		if bloomMonths == nil {
			bloomMonths = []int{}
		}

		indoor := base.Indoor
		if seed.IndoorSuitable != nil {
			indoor = *seed.IndoorSuitable
		}

		pests := seed.CommonPests
		if len(pests) == 0 {
			pests = base.Pests
		}

		cls := r.classification
		if displaySci != r.canonical {
			cls.Species = displaySci
		}
		fam := cls.Family
		if fam == "" {
			fam = "Plantae"
		}

		powoRegsTrim := trimRegions(r.powoRegions, 12)

		sp := BotanicalSpecies{
			ID:               id,
			ScientificName:   displaySci,
			Synonyms:         syns,
			Family:           fam,
			Classification:   cls,
			Ru:               ruName,
			En:               enName,
			Aliases:          aliases,
			Category:         seed.Category,
			Origin: Origin{
				RegionRu:     seed.RegionRuFallback,
				RegionEn:     seed.RegionEnFallback,
				Continent:    continent,
				CountriesIso: validCountries,
			},
			BloomMonthsNorth: bloomMonths,
			FeedMonthsNorth:  feedMonths,
			IsNonFlowering:   seed.IsNonFlowering,
			Sun:              seed.Sun,
			Water:            seed.Water,
			Mist:             seed.Mist,
			Iv:               seed.Iv,
			IndoorSuitable:   indoor,
			MinTempC:         seed.MinTempC,
			Toxicity:         seed.Toxicity,
			CareHints:        base.Care,
			CommonPests:      pests,
			Provenance: Provenance{
				GbifKey:           r.gbifKey,
				GbifStatus:        gbifStatus,
				PowoId:            r.powoID,
				PowoNativeRegions: powoRegsTrim,
				WikidataId:        wd.QID,
				WikiRuUrl:         wd.WikiRuURL,
				CareSource:        "baseline",
				VerifiedAt:        verifiedAt,
			},
		}
		out = append(out, sp)
	}

	if limit <= 0 && len(out) < 200 {
		return fmt.Errorf("expected >= 200 species, got %d", len(out))
	}

	encoded, err := json.MarshalIndent(out, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(outPath, append(encoded, '\n'), 0o644); err != nil {
		return err
	}

	fmt.Printf(
		"Grounding complete: total=%d | GBIF_verified=%d | POWO_matched=%d | POWO_native_ISO=%d | GBIF_dist_ISO=%d | Wikidata_matched=%d\n",
		len(out), len(out), powoMatched, powoIsoUsed, gbifIsoUsed, wdMatched,
	)
	return nil
}

func enrichWithWcvp(inPath, outPath, worldMapPath, wcvpDir string) error {
	if strings.TrimSpace(wcvpDir) == "" {
		return errors.New("-wcvp directory is required when -enrich-wcvp is set")
	}
	if strings.TrimSpace(inPath) == "" {
		inPath = outPath
	}

	raw, err := os.ReadFile(inPath)
	if err != nil {
		return fmt.Errorf("read %s: %w", inPath, err)
	}
	var species []BotanicalSpecies
	if err := json.Unmarshal(raw, &species); err != nil {
		return fmt.Errorf("parse %s: %w", inPath, err)
	}
	validWorldIso, err := loadWorldMapIso(worldMapPath)
	if err != nil {
		return fmt.Errorf("read world-map: %w", err)
	}

	var targetNames []string
	for _, sp := range species {
		targetNames = append(targetNames, sp.ScientificName)
		targetNames = append(targetNames, sp.Synonyms...)
	}

	fmt.Printf("[wcvp-enrich] scanning local WCVP snapshot in %s for %d species...\n", wcvpDir, len(species))
	wcvpIdx, err := loadWcvpIndex(wcvpDir, targetNames)
	if err != nil {
		return fmt.Errorf("load WCVP: %w", err)
	}

	powoMatched := 0
	powoIsoUsed := 0
	preservedOrigin := 0

	for i := range species {
		sp := &species[i]
		candidates := append([]string{sp.ScientificName}, sp.Synonyms...)
		rec, ok := wcvpIdx.Lookup(candidates...)
		if !ok {
			preservedOrigin++
			continue
		}
		powoMatched++
		sp.Provenance.PowoId = rec.PowoID
		sp.Provenance.PowoNativeRegions = trimRegions(rec.NativeRegions, 12)

		powoIso, powoCont := MapTdwgToIso2(rec.NativeTDWG, validWorldIso)
		if len(powoIso) > 0 {
			for _, cCode := range powoIso {
				if !IsValidWorldIso2(cCode, validWorldIso) {
					return fmt.Errorf("invalid ISO alpha-2 code %q from WCVP for %s", cCode, sp.ScientificName)
				}
			}
			sp.Origin.CountriesIso = powoIso
			if powoCont != "" {
				sp.Origin.Continent = powoCont
			}
			powoIsoUsed++
		} else {
			preservedOrigin++
		}
	}

	encoded, err := json.MarshalIndent(species, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(outPath, append(encoded, '\n'), 0o644); err != nil {
		return err
	}

	fmt.Printf(
		"[wcvp-enrich] complete: total=%d | POWO_matched=%d | POWO_native_ISO=%d | preserved_origin=%d\n",
		len(species), powoMatched, powoIsoUsed, preservedOrigin,
	)
	return nil
}

func main() {
	seedsPath := flag.String("seeds", "./seeds.json", "Path to seed species list")
	worldMapPath := flag.String("worldmap", "../../public/data/world-map.json", "Path to world-map.json")
	outPath := flag.String("out", "../../public/data/botanical-db.json", "Output botanical-db.json path")
	cacheDir := flag.String("cache", "../../.cache/botanygen", "HTTP response cache directory")
	wcvpDir := flag.String("wcvp", "", "Path to local unpacked Kew WCVP directory (wcvp_names.csv, wcvp_distribution.csv)")
	enrichWcvp := flag.Bool("enrich-wcvp", false, "Enrich existing botanical-db.json using local WCVP data only (no network requests)")
	inPath := flag.String("in", "", "Input botanical-db.json path for -enrich-wcvp mode (defaults to -out)")
	workers := flag.Int("workers", 8, "Concurrent grounding workers")
	limit := flag.Int("limit", 0, "Limit to N diverse species across categories (0 = all)")
	flag.Parse()

	var err error
	if *enrichWcvp {
		err = enrichWithWcvp(*inPath, *outPath, *worldMapPath, *wcvpDir)
	} else {
		err = run(*seedsPath, *worldMapPath, *outPath, *cacheDir, *wcvpDir, *workers, *limit)
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "botanygen error: %v\n", err)
		os.Exit(1)
	}
}

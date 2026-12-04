package main

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

type wcvpRecord struct {
	PlantNameID   string
	PowoID        string
	TaxonName     string
	TaxonStatus   string
	NativeTDWG    []string
	NativeRegions []string
}

type wcvpIndex struct {
	byNorm map[string]*wcvpRecord
}

type wcvpNameCand struct {
	PlantNameID string
	TaxonName   string
	TaxonStatus string
	AcceptedID  string
	PowoID      string
}

func wcvpNormKey(name string) string {
	return strings.ToLower(normalizeHybridName(name))
}

func formatPowoID(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	if strings.HasPrefix(raw, "urn:") {
		return raw
	}
	return "urn:lsid:ipni.org:names:" + raw
}

func parsePipeHeader(line string, required []string) (map[string]int, error) {
	cols := strings.Split(strings.TrimRight(line, "\r\n"), "|")
	idx := make(map[string]int, len(cols))
	for i, col := range cols {
		idx[strings.TrimSpace(col)] = i
	}
	for _, req := range required {
		if _, ok := idx[req]; !ok {
			return nil, fmt.Errorf("missing required column %q", req)
		}
	}
	return idx, nil
}

func scanLines(path string, fn func(line string) error) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()

	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 64*1024), 4*1024*1024)
	for sc.Scan() {
		if err := fn(sc.Text()); err != nil {
			return err
		}
	}
	return sc.Err()
}

func loadWcvpIndex(wcvpDir string, targetNames []string) (*wcvpIndex, error) {
	wanted := make(map[string]bool, len(targetNames))
	for _, n := range targetNames {
		if k := wcvpNormKey(n); k != "" {
			wanted[k] = true
		}
	}
	if len(wanted) == 0 {
		return &wcvpIndex{byNorm: map[string]*wcvpRecord{}}, nil
	}

	namesPath := filepath.Join(wcvpDir, "wcvp_names.csv")
	distPath := filepath.Join(wcvpDir, "wcvp_distribution.csv")

	candsByNorm := map[string][]wcvpNameCand{}
	seenByID := map[string]wcvpNameCand{}
	var nameIdx map[string]int
	lineNum := 0

	err := scanLines(namesPath, func(line string) error {
		lineNum++
		if lineNum == 1 {
			var hErr error
			nameIdx, hErr = parsePipeHeader(line, []string{
				"plant_name_id", "taxon_rank", "taxon_status",
				"taxon_name", "accepted_plant_name_id", "powo_id",
			})
			return hErr
		}
		parts := strings.Split(strings.TrimRight(line, "\r\n"), "|")
		if len(parts) < len(nameIdx) {
			return fmt.Errorf("%s:%d: expected %d columns, got %d", namesPath, lineNum, len(nameIdx), len(parts))
		}
		if parts[nameIdx["taxon_rank"]] != "Species" {
			return nil
		}
		tname := parts[nameIdx["taxon_name"]]
		norm := wcvpNormKey(tname)
		if !wanted[norm] {
			return nil
		}
		cand := wcvpNameCand{
			PlantNameID: parts[nameIdx["plant_name_id"]],
			TaxonName:   tname,
			TaxonStatus: parts[nameIdx["taxon_status"]],
			AcceptedID:  parts[nameIdx["accepted_plant_name_id"]],
			PowoID:      parts[nameIdx["powo_id"]],
		}
		candsByNorm[norm] = append(candsByNorm[norm], cand)
		seenByID[cand.PlantNameID] = cand
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", namesPath, err)
	}

	missingAcc := map[string]bool{}
	for _, list := range candsByNorm {
		for _, c := range list {
			if c.AcceptedID != "" {
				if _, ok := seenByID[c.AcceptedID]; !ok {
					missingAcc[c.AcceptedID] = true
				}
			}
		}
	}

	if len(missingAcc) > 0 {
		accLine := 0
		err = scanLines(namesPath, func(line string) error {
			accLine++
			if accLine == 1 {
				return nil
			}
			parts := strings.Split(strings.TrimRight(line, "\r\n"), "|")
			if len(parts) < len(nameIdx) {
				return nil
			}
			pid := parts[nameIdx["plant_name_id"]]
			if !missingAcc[pid] {
				return nil
			}
			seenByID[pid] = wcvpNameCand{
				PlantNameID: pid,
				TaxonName:   parts[nameIdx["taxon_name"]],
				TaxonStatus: parts[nameIdx["taxon_status"]],
				AcceptedID:  parts[nameIdx["accepted_plant_name_id"]],
				PowoID:      parts[nameIdx["powo_id"]],
			}
			return nil
		})
		if err != nil {
			return nil, fmt.Errorf("resolve accepted WCVP IDs: %w", err)
		}
	}

	byNorm := make(map[string]*wcvpRecord, len(candsByNorm))
	neededDistIDs := map[string]bool{}

	for norm, list := range candsByNorm {
		chosen, distID, powoID, ok := pickBestWcvpCandidate(list, seenByID)
		if !ok {
			continue
		}
		neededDistIDs[distID] = true
		byNorm[norm] = &wcvpRecord{
			PlantNameID: distID,
			PowoID:      formatPowoID(powoID),
			TaxonName:   chosen.TaxonName,
			TaxonStatus: chosen.TaxonStatus,
		}
	}

	if len(neededDistIDs) > 0 {
		tdwgByID := map[string]map[string]bool{}
		regionsByID := map[string]map[string]bool{}
		var distIdx map[string]int
		dLine := 0

		err = scanLines(distPath, func(line string) error {
			dLine++
			if dLine == 1 {
				var hErr error
				distIdx, hErr = parsePipeHeader(line, []string{
					"plant_name_id", "area_code_l3", "area",
					"introduced", "extinct", "location_doubtful",
				})
				return hErr
			}
			parts := strings.Split(strings.TrimRight(line, "\r\n"), "|")
			if len(parts) < len(distIdx) {
				return fmt.Errorf("%s:%d: expected %d columns, got %d", distPath, dLine, len(distIdx), len(parts))
			}
			pid := parts[distIdx["plant_name_id"]]
			if !neededDistIDs[pid] {
				return nil
			}
			if parts[distIdx["introduced"]] != "0" ||
				parts[distIdx["extinct"]] != "0" ||
				parts[distIdx["location_doubtful"]] != "0" {
				return nil
			}
			if code := strings.TrimSpace(parts[distIdx["area_code_l3"]]); code != "" {
				if tdwgByID[pid] == nil {
					tdwgByID[pid] = map[string]bool{}
				}
				tdwgByID[pid][code] = true
			}
			if area := strings.TrimSpace(parts[distIdx["area"]]); area != "" {
				if regionsByID[pid] == nil {
					regionsByID[pid] = map[string]bool{}
				}
				regionsByID[pid][area] = true
			}
			return nil
		})
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", distPath, err)
		}

		for _, rec := range byNorm {
			if codes := tdwgByID[rec.PlantNameID]; len(codes) > 0 {
				rec.NativeTDWG = make([]string, 0, len(codes))
				for c := range codes {
					rec.NativeTDWG = append(rec.NativeTDWG, c)
				}
				sort.Strings(rec.NativeTDWG)
			}
			if regs := regionsByID[rec.PlantNameID]; len(regs) > 0 {
				rec.NativeRegions = make([]string, 0, len(regs))
				for r := range regs {
					rec.NativeRegions = append(rec.NativeRegions, r)
				}
				sort.Strings(rec.NativeRegions)
			}
		}
	}

	return &wcvpIndex{byNorm: byNorm}, nil
}

func pickBestWcvpCandidate(list []wcvpNameCand, seenByID map[string]wcvpNameCand) (chosen wcvpNameCand, distID string, powoID string, ok bool) {
	for _, c := range list {
		if c.TaxonStatus == "Accepted" {
			return c, c.PlantNameID, c.PowoID, true
		}
	}
	for _, c := range list {
		if c.TaxonStatus == "Artificial Hybrid" {
			return c, c.PlantNameID, c.PowoID, true
		}
	}
	for _, c := range list {
		if c.TaxonStatus == "Synonym" && c.AcceptedID != "" {
			if acc, found := seenByID[c.AcceptedID]; found {
				pid := acc.PowoID
				if pid == "" {
					pid = c.PowoID
				}
				return c, acc.PlantNameID, pid, true
			}
		}
	}
	for _, c := range list {
		if c.PowoID != "" {
			return c, c.PlantNameID, c.PowoID, true
		}
	}
	return wcvpNameCand{}, "", "", false
}

func (idx *wcvpIndex) Lookup(names ...string) (*wcvpRecord, bool) {
	if idx == nil {
		return nil, false
	}
	for _, n := range names {
		if rec, ok := idx.byNorm[wcvpNormKey(n)]; ok && rec != nil {
			return rec, true
		}
	}
	return nil, false
}

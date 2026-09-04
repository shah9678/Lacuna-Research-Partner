"""Does the gap map find gaps that are really there, and stay quiet when they aren't?

These are the tests the old hardcoded implementation could never have passed:
they construct corpora whose structure is known in advance and check that the
detector recovers it. A gap detector that cannot demonstrate this is decoration.
"""
from __future__ import annotations

import math
import random

import numpy as np
import pytest

from app.science.gapmap import MIN_PAPERS_FOR_VOIDS, build_gap_map, classical_mds

# A synthetic field of research laid out on a concept plane. Each anchor is a
# subfield with its own vocabulary; a paper's text is drawn from the anchors in
# proportion to how close it sits to each. Papers near the middle of two anchors
# genuinely read like hybrid work, so the corpus forms one *connected* manifold —
# which is what a real literature looks like, and what the detector must handle.
#
# Because we control where each paper sits, we can carve a hole at a known
# coordinate and check the detector finds that hole and not some other one.
ANCHORS: dict[tuple[float, float], str] = {
    (0.15, 0.15): """kinetics folding intermediate chaperone denatured nucleation
                     hydrophobic collapse barrier native unfolded transition""",
    (0.85, 0.15): """crystallography diffraction refinement lattice synchrotron
                     phasing anisotropic occupancy reflection twinning mosaic""",
    (0.15, 0.85): """simulation trajectory forcefield solvent ensemble sampling
                     integrator thermostat replica coarse grained barostat""",
    (0.85, 0.85): """spectroscopy resonance chemical shift relaxation coupling
                     dipolar quadrupolar linewidth deuterium saturation""",
    (0.50, 0.50): """binding affinity ligand pocket allosteric conformational
                     selectivity inhibitor docking cooperativity occupancy""",
}
_TEMPERATURE = 0.28


def _text_at(x: float, y: float, rng: random.Random, n_words: int = 70) -> str:
    """Vocabulary mixture determined by position on the concept plane."""
    positions = list(ANCHORS.keys())
    weights = [
        math.exp(-math.dist((x, y), p) / _TEMPERATURE) for p in positions
    ]
    total = sum(weights)
    words: list[str] = []
    for pos, weight in zip(positions, weights, strict=True):
        share = round(n_words * weight / total)
        words.extend(rng.choices(ANCHORS[pos].split(), k=share))
    rng.shuffle(words)
    return " ".join(words)


def concept_plane_corpus(
    n: int = 60,
    hole: tuple[float, float, float] | None = None,
    seed: int = 11,
) -> list[dict]:
    """A connected literature of `n` papers, optionally with a hole carved out.

    `hole` is (cx, cy, radius) in concept-plane coordinates — no paper is placed
    inside it, which is exactly the situation the product claims to detect.
    """
    rng = random.Random(seed)
    papers: list[dict] = []
    attempts = 0
    while len(papers) < n and attempts < n * 200:
        attempts += 1
        x, y = rng.random(), rng.random()
        if hole and math.dist((x, y), (hole[0], hole[1])) < hole[2]:
            continue
        idx = len(papers)
        body = _text_at(x, y, rng)
        papers.append({
            "external_id": f"p{idx}",
            "title": f"Study {idx}: " + " ".join(body.split()[:5]),
            "abstract": body,
            "year": rng.randint(2015, 2024),
            "citation_count": rng.randint(0, 80),
            "_true_x": x, "_true_y": y,   # ground truth, ignored by the detector
        })
    return papers


def _projected_position_of_truth(result: dict, papers: list[dict],
                                 target: tuple[float, float]) -> tuple[float, float]:
    """Where a concept-plane coordinate lands on the projected map.

    MDS output is arbitrary up to rotation and reflection, so ground truth has
    to be carried across by the papers themselves: take the papers nearest the
    target in true coordinates and average their projected positions.
    """
    nodes = {node["index"]: node for node in result["graph"]["nodes"]}
    ranked = sorted(
        range(len(papers)),
        key=lambda i: math.dist((papers[i]["_true_x"], papers[i]["_true_y"]), target),
    )[:6]
    xs = [nodes[i]["x"] for i in ranked]
    ys = [nodes[i]["y"] for i in ranked]
    return float(np.mean(xs)), float(np.mean(ys))


def _paper(idx: int, vocab: str, rng: random.Random, year: int = 2022) -> dict:
    words = vocab.split()
    body = " ".join(rng.choices(words, k=60))
    return {
        "external_id": f"p{idx}",
        "title": f"Study {idx}: " + " ".join(rng.sample(words, 4)),
        "abstract": body,
        "year": year,
        "citation_count": rng.randint(0, 50),
    }


def _corpus(counts: dict[str, int], seed: int = 7) -> list[dict]:
    """Disjoint-vocabulary corpus — deliberately pathological, used to test the
    fragmentation path rather than the interior-void path."""
    rng = random.Random(seed)
    papers, idx = [], 0
    for vocab, n in counts.items():
        for _ in range(n):
            papers.append(_paper(idx, vocab, rng))
            idx += 1
    return papers


VOCAB_A = """kinetics folding intermediate chaperone denatured nucleation
             hydrophobic collapse residue topology barrier native"""
VOCAB_B = """crystallography diffraction resolution refinement lattice
             synchrotron phasing electron density anisotropic occupancy"""


# ---------------------------------------------------------------------------
# Projection
# ---------------------------------------------------------------------------
def test_classical_mds_recovers_known_geometry():
    """MDS on distances from real 2D points should recover those points up to
    rotation — so the distance between any two of them is preserved."""
    import numpy as np

    truth = np.array([[0.0, 0.0], [3.0, 0.0], [0.0, 4.0], [3.0, 4.0], [1.5, 2.0]])
    distances = np.linalg.norm(truth[:, None, :] - truth[None, :, :], axis=-1)
    coords, retained = classical_mds(distances)

    recovered = np.linalg.norm(coords[:, None, :] - coords[None, :, :], axis=-1)
    assert np.allclose(distances, recovered, atol=1e-8)
    assert retained == pytest.approx(1.0, abs=1e-9)


def test_classical_mds_is_deterministic():
    """The map must not move under the user between two runs."""
    papers = _corpus({VOCAB_A: 10, VOCAB_B: 10})
    first = build_gap_map(papers, "q")
    second = build_gap_map(papers, "q")
    assert first["graph"]["nodes"] == second["graph"]["nodes"]
    assert [v["centroid"] for v in first["voids"]] == [v["centroid"] for v in second["voids"]]


# ---------------------------------------------------------------------------
# Refusing to answer
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("n", [0, 1, 2])
def test_tiny_corpus_refuses_rather_than_inventing(n):
    result = build_gap_map(_corpus({VOCAB_A: n}), "q")
    assert result["status"] == "corpus_too_small"
    assert result["voids"] == []
    assert "message" in result


def test_below_threshold_maps_but_reports_no_voids():
    result = build_gap_map(_corpus({VOCAB_A: 3, VOCAB_B: 3}), "q")
    assert result["status"] == "map_only"
    assert result["voids"] == []
    assert len(result["graph"]["nodes"]) == 6
    assert str(MIN_PAPERS_FOR_VOIDS) in result["message"]


# ---------------------------------------------------------------------------
# The claim the product is built on
# ---------------------------------------------------------------------------
def test_type_one_error_is_calibrated():
    """The load-bearing statistical test.

    Feed the detector point patterns drawn from its own null hypothesis and it
    must cry gap no more often than alpha. This is what separates a measurement
    from a plausible-sounding story: the old implementation returned three gaps
    for every input, so its false-positive rate was 1.0 by construction.

    Runs on raw point patterns rather than text, so it exercises the statistics
    without paying for the embedding pipeline.
    """
    import app.science.gapmap as G

    rng = np.random.default_rng(2024)
    trials, hits = 60, 0
    for _ in range(trials):
        xy = rng.uniform(0, 1, size=(70, 2))
        raw, _axis, bw = G._density_grid(xy)
        inside = G._hull_mask(xy)
        density = G._normalise(raw, inside)
        cutoff, nulls = G._null_envelope(xy, inside, bw)
        area = max(int(inside.sum()), 1)
        hits += any(
            G._p_value(c.sum() / area, nulls) <= G.VOID_ALPHA
            for c in G._components(density, inside, cutoff)
        )
    rate = hits / trials
    # Three standard errors of slack around the nominal alpha.
    assert rate <= 0.15, f"type-I error {rate:.3f} far exceeds alpha={G.VOID_ALPHA}"


def test_detects_holes_far_more_often_than_it_invents_them():
    """Power against specificity, across independent corpora.

    A single seed proves nothing either way; what matters is that carving a hole
    changes the answer far more often than reseeding does.
    """
    seeds = [11, 23, 37, 51, 67, 83]
    hole = (0.5, 0.5, 0.26)
    detected = sum(
        bool(build_gap_map(concept_plane_corpus(70, hole, s), "q")["voids"]) for s in seeds
    )
    invented = sum(
        bool(build_gap_map(concept_plane_corpus(70, None, s), "q")["voids"]) for s in seeds
    )
    assert detected >= 5, f"only found the carved hole in {detected}/{len(seeds)} corpora"
    assert invented <= 1, f"reported a gap in {invented}/{len(seeds)} hole-free corpora"
    assert detected > invented


def test_reports_its_own_detection_limit():
    """"We found nothing" and "anything here is too small for us to see" are
    different claims, and a tool that conflates them is lying by omission."""
    result = build_gap_map(concept_plane_corpus(n=70, hole=None), "no hole here")
    limit = result["null_model"]["detection_limit_area_fraction"]
    assert 0.0 < limit < 1.0
    assert "%" in result["null_model"]["detection_limit_note"]


def test_finds_a_hole_that_was_deliberately_carved():
    """Carve a hole at a known place; the detector must find it there."""
    hole = (0.5, 0.5, 0.26)
    papers = concept_plane_corpus(n=70, hole=hole)
    result = build_gap_map(papers, "binding kinetics")

    assert result["status"] == "ok", f"status was {result['status']}"
    assert result["voids"], "a corpus with a carved hole must report a void"

    top = result["voids"][0]
    assert top["p_value"] <= 0.05
    assert top["enclosure"] >= 0.45
    assert top["density_ratio"] is not None and top["density_ratio"] < 1.0

    # The void must be *where the hole is*, not merely somewhere.
    expected = _projected_position_of_truth(result, papers, (hole[0], hole[1]))
    found = (top["centroid"]["x"], top["centroid"]["y"])
    assert math.dist(expected, found) < 0.25, (
        f"void centred at {found}, but the carved hole projects to {expected}"
    )


def test_filling_the_hole_closes_the_void():
    """The falsification test. Publish into the gap and it must stop being one."""
    hole = (0.5, 0.5, 0.26)
    with_hole = build_gap_map(concept_plane_corpus(n=70, hole=hole), "q")
    without_hole = build_gap_map(concept_plane_corpus(n=70, hole=None), "q")

    assert with_hole["voids"], "control corpus should show the carved void"
    assert not without_hole["voids"], (
        "filling the hole must close the void — still reporting "
        f"{len(without_hole['voids'])}"
    )


def test_void_labels_come_from_the_corpus_vocabulary():
    result = build_gap_map(concept_plane_corpus(n=70, hole=(0.5, 0.5, 0.26)), "q")
    corpus_words = {w for vocab in ANCHORS.values() for w in vocab.split()}
    top = result["voids"][0]
    terms = top["flank_a_terms"] + top["flank_b_terms"]
    assert terms, "voids must be labelled from the bordering papers' vocabulary"
    assert any(any(w in corpus_words for w in t.split()) for t in terms), (
        f"labels {terms} contain nothing from the actual corpus"
    )


def test_disjoint_literatures_are_reported_as_fragmentation_not_a_gap():
    """Two fields that never meet is a different finding from a hole in one field."""
    result = build_gap_map(_corpus({VOCAB_A: 14, VOCAB_B: 14}), "q")

    assert result["status"] == "fragmented_corpus"
    assert result["voids"] == [], "a wide unenclosed channel is not an interior void"
    assert result["channels"], "the channel between the two literatures must be reported"
    assert result["channels"][0]["kind"] == "unbridged_channel"
    assert "bridge" in result["interpretation"].lower()


def test_voids_never_sit_outside_the_literature():
    """The empty rim around a corpus is the edge of the map, not a discovery."""
    from scipy.spatial import Delaunay

    papers = concept_plane_corpus(n=70, hole=(0.5, 0.5, 0.26))
    result = build_gap_map(papers, "q")
    points = np.array([[n["x"], n["y"]] for n in result["graph"]["nodes"]])
    hull = Delaunay(points)
    for void in result["voids"] + result.get("channels", []):
        centroid = [void["centroid"]["x"], void["centroid"]["y"]]
        assert hull.find_simplex(centroid) >= 0, (
            f"{void['id']} is outside the convex hull of the corpus"
        )


def test_reports_projection_quality_honestly():
    result = build_gap_map(concept_plane_corpus(n=70, hole=(0.5, 0.5, 0.26)), "q")
    method = result["method"]
    assert 0.0 <= method["trustworthiness"] <= 1.0
    assert 0.0 <= method["variance_retained_2d"] <= 1.0
    assert method["projection"].startswith("classical MDS")
    assert result["caveat"]
    assert result["null_model"]["simulations"] >= 99


def test_no_fabricated_confidence_anywhere():
    """The old build shipped invented confidence scores. Nothing may reintroduce them."""
    result = build_gap_map(concept_plane_corpus(n=70, hole=(0.5, 0.5, 0.26)), "q")
    for void in result["voids"]:
        assert "confidence" not in void
        # Every quantity attached to a void must be a measurement.
        assert 0.0 <= void["enclosure"] <= 1.0
        assert 0.0 < void["p_value"] <= 1.0
        assert void["cell_count"] > 0
        assert void["bordering_paper_indices"]


def test_edges_are_mutual_nearest_neighbours_not_shared_tags():
    result = build_gap_map(concept_plane_corpus(n=70, hole=(0.5, 0.5, 0.26)), "q")
    ids = {n["id"] for n in result["graph"]["nodes"]}
    for edge in result["graph"]["edges"]:
        assert edge["source"] in ids and edge["target"] in ids
        assert 0.0 <= edge["similarity"] <= 1.0
    n = len(result["graph"]["nodes"])
    assert len(result["graph"]["edges"]) < n * (n - 1) / 2

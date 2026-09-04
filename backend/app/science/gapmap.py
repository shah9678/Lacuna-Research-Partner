"""Gap detection: find genuine low-density voids in a literature manifold.

The pipeline, all of it computed and all of it checkable:

  1. Embed each paper (see embeddings.py).
  2. Project to 2D with classical multidimensional scaling (Torgerson 1952) on
     the cosine distance matrix. Deterministic — no random seed, no re-runs that
     move the map under the user.
  3. Measure how much the projection lied, with `trustworthiness`. If the 2D
     picture does not preserve high-dimensional neighbourhoods, every void on it
     is a projection artefact and we say so instead of drawing conclusions.
  4. Estimate density with a Gaussian KDE, at the corpus's own resolution limit.
  5. Mask to the convex hull of the corpus. The empty space *outside* the
     literature is not a gap — it is the edge of the map. Only interior voids
     count. This is the single most important correctness rule here.
  6. Test each candidate void against a Monte Carlo null model: papers scattered
     uniformly at random inside the same hull. Any corpus, however evenly
     spread, has a sparsest 20% — so a *percentile* threshold manufactures gaps
     out of nothing. The question is whether this region is emptier than chance
     would produce, and the honest answer is a p-value from a spatial envelope
     test (the same logic as Ripley's K envelopes), with the maximum void area
     as the test statistic so multiplicity across grid cells is handled.
  7. For each surviving void, compute honest diagnostics: how enclosed it is,
     how large, which papers border it, and how far the nearest work sits.

What this deliberately does NOT do is assign a "confidence" that some
discovery is waiting there. Density is a statement about where people have
published, not about where truth is. The p-value says "this hole is unlikely to
be an accident of sampling" — it does not say anything is hiding in it. Every
void is a *candidate* a human has to judge, and the payload says so in a field
the UI is obliged to render.
"""
from __future__ import annotations

from typing import TYPE_CHECKING

import numpy as np

if TYPE_CHECKING:  # import cycle at runtime; only the annotation needs it
    from .embeddings import EmbeddingResult

# A void is only meaningful if there is enough literature to have a shape.
MIN_PAPERS_FOR_VOIDS = 8
# Below this, the 2D projection has mangled the neighbourhood structure badly
# enough that its empty regions carry no information.
MIN_TRUSTWORTHINESS = 0.55
# A void must beat this p-value against the uniform null to be reported at all.
VOID_ALPHA = 0.05
# A "void" spanning more than this much of the hull, with little enclosure, is
# not a hole in a field — it is the empty channel between two fields that never
# talk to each other. That is a real and valuable finding, but a different one,
# and calling it a gap in a single literature would be misleading.
MAX_INTERIOR_VOID_AREA = 0.35
# An interior void must be walled in by published work on at least this much of
# its perimeter. Below it, the region opens onto the unexplored rim.
MIN_INTERIOR_ENCLOSURE = 0.45

_GRID = 56              # KDE evaluation grid resolution
_NULL_SIMS = 99         # Monte Carlo replicates; p resolves to 1/100
_SPARSE_QUANTILE = 10.0  # density quantile (of the null) defining "sparse"
_MIN_VOID_CELLS = 6     # ignore single-cell speckle
_MARGIN = 0.06          # keep points off the very edge of the [0,1] canvas
_RNG_SEED = 0           # the same corpus must always give the same p-values

# Kernel width as a multiple of the median nearest-neighbour distance.
#
# Scott's and Silverman's rules deliberately oversmooth: they minimise integrated
# squared error for *estimating a density*, which is a different job from
# *resolving a hole in one*. At n≈70 Scott's rule picks a kernel wide enough to
# smooth straight over a void three times the typical inter-paper spacing — the
# corpus with a hole in it then reads denser at the hole than a corpus without
# one, which is exactly backwards. The resolution limit of a point pattern is its
# own spacing, so that is what sets the kernel here.
#
# Making the kernel this narrow does mean ordinary inter-paper gaps show up as
# candidate voids. That is fine, and it is why the null model exists: the
# simulations run at the same bandwidth and the same n, so chance gaps are
# absorbed into the null distribution rather than reported as findings.
_BW_NN_MULTIPLE = 1.6
_BW_MIN, _BW_MAX = 0.02, 0.20


# ---------------------------------------------------------------------------
# Projection
# ---------------------------------------------------------------------------
def _document(paper: dict) -> str:
    """Local import shim so the inline lexical path does not create a cycle."""
    from .embeddings import paper_document

    return paper_document(paper)


def classical_mds(distances: np.ndarray) -> tuple[np.ndarray, float]:
    """Torgerson scaling: eigendecomposition of the double-centred Gram matrix.

    Returns (n x 2 coordinates, fraction of distance variance retained).
    Deterministic, unlike stochastic embeddings such as t-SNE or UMAP.
    """
    n = distances.shape[0]
    D2 = distances**2
    J = np.eye(n) - np.ones((n, n)) / n
    B = -0.5 * J @ D2 @ J
    B = (B + B.T) / 2  # enforce symmetry against float drift

    eigvals, eigvecs = np.linalg.eigh(B)
    order = np.argsort(eigvals)[::-1]
    eigvals, eigvecs = eigvals[order], eigvecs[:, order]

    positive = np.clip(eigvals, 0, None)
    top = positive[:2]
    coords = eigvecs[:, :2] * np.sqrt(top)
    retained = float(top.sum() / positive.sum()) if positive.sum() > 0 else 0.0
    return coords, retained


def _to_unit_square(coords: np.ndarray) -> np.ndarray:
    """Scale into [MARGIN, 1-MARGIN]^2, preserving aspect ratio.

    Preserving aspect matters: stretching each axis independently would distort
    the very distances the map is supposed to communicate.
    """
    mins, maxs = coords.min(axis=0), coords.max(axis=0)
    span = float(np.max(maxs - mins))
    if span <= 0:
        return np.full_like(coords, 0.5)
    centred = coords - (mins + maxs) / 2
    scaled = centred / span * (1 - 2 * _MARGIN)
    return scaled + 0.5


# ---------------------------------------------------------------------------
# Density and voids
# ---------------------------------------------------------------------------
def resolution_bandwidth(xy: np.ndarray) -> float:
    """Kernel width set by the point pattern's own resolution limit.

    Returned in the units `gaussian_kde` expects: a factor scaling the data's
    standard deviation, so that the resulting kernel sigma is
    `_BW_NN_MULTIPLE` times the median nearest-neighbour distance.
    """
    from scipy.spatial import cKDTree

    if xy.shape[0] < 2:
        return 0.1
    nn = cKDTree(xy).query(xy, k=2)[0][:, 1]
    median_nn = float(np.median(nn))
    spread = float(np.mean(xy.std(axis=0)))
    if spread <= 0:
        return 0.1
    sigma = float(np.clip(_BW_NN_MULTIPLE * median_nn, _BW_MIN, _BW_MAX))
    return sigma / spread


def _density_grid(xy: np.ndarray, res: int = _GRID,
                  bw: float | None = None) -> tuple[np.ndarray, np.ndarray, float]:
    """Gaussian KDE over a regular grid.

    `bw` is exposed so the null simulations can be smoothed *identically* to the
    observed corpus. Letting each null replicate pick its own bandwidth would
    compare two differently-blurred pictures and quietly invalidate the test.
    """
    from scipy.stats import gaussian_kde

    axis = np.linspace(0.0, 1.0, res)
    gx, gy = np.meshgrid(axis, axis)
    positions = np.vstack([gx.ravel(), gy.ravel()])

    try:
        kde = gaussian_kde(xy.T, bw_method=bw or resolution_bandwidth(xy))
        density = kde(positions).reshape(res, res)
        used_bw = float(kde.factor)
    except np.linalg.LinAlgError:
        # Degenerate corpus (all papers effectively collinear). Fall back to a
        # simple distance-to-nearest-paper field rather than failing outright.
        from scipy.spatial import cKDTree

        d, _ = cKDTree(xy).query(positions.T, k=1)
        density = 1.0 / (d.reshape(res, res) + 1e-6)
        used_bw = float(bw or 0.0)
    return density, axis, used_bw


def _normalise(field: np.ndarray, inside: np.ndarray) -> np.ndarray:
    """Express density as a multiple of the map's own mean interior density.

    Without this the test is confounded by scale: a corpus with a hole in it
    packs the same number of papers into less area, so *every* part of it —
    including the hole — reads denser in absolute terms than a uniform null of
    the same size. Normalising makes the comparison about shape, which is the
    only thing a gap actually is.
    """
    interior = field[inside]
    mean = float(interior.mean()) if interior.size else 0.0
    return field / mean if mean > 0 else field


def _hull_mask(xy: np.ndarray, res: int = _GRID) -> np.ndarray:
    """True for grid cells inside the convex hull of the corpus."""
    from scipy.spatial import Delaunay, QhullError

    axis = np.linspace(0.0, 1.0, res)
    gx, gy = np.meshgrid(axis, axis)
    grid = np.column_stack([gx.ravel(), gy.ravel()])
    try:
        hull = Delaunay(xy)
        inside = hull.find_simplex(grid) >= 0
    except (QhullError, ValueError):
        # Fewer than 3 non-collinear points: no interior exists.
        inside = np.zeros(grid.shape[0], dtype=bool)
    return inside.reshape(res, res)


def _components(density: np.ndarray, inside: np.ndarray, cutoff: float) -> list[np.ndarray]:
    """Connected components of the sparse-but-interior region."""
    from scipy.ndimage import label

    sparse = (density <= cutoff) & inside
    labelled, count = label(sparse)
    return [
        labelled == i
        for i in range(1, count + 1)
        if (labelled == i).sum() >= _MIN_VOID_CELLS
    ]


def _uniform_in_hull(n: int, xy: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    """Sample n points uniformly at random inside the corpus's convex hull.

    This is the null hypothesis: a field of the same size and the same overall
    extent, with no structure at all. If a void survives comparison with this,
    it is not simply the gap you always get from scattering n points on a plane.
    """
    from scipy.spatial import Delaunay

    hull = Delaunay(xy)
    lo, hi = xy.min(axis=0), xy.max(axis=0)
    out = np.empty((0, 2))
    while out.shape[0] < n:
        batch = rng.uniform(lo, hi, size=(max(n * 4, 64), 2))
        out = np.vstack([out, batch[hull.find_simplex(batch) >= 0]])
    return out[:n]


def _null_envelope(xy: np.ndarray, inside: np.ndarray, bw: float,
                   sims: int = _NULL_SIMS) -> tuple[float, np.ndarray]:
    """Monte Carlo envelope for the uniform null.

    Every replicate is smoothed with the observed corpus's bandwidth and then
    normalised the same way, so the only difference between the real field and
    a null field is the arrangement of the papers — which is the hypothesis
    under test.

    Returns (relative-density cutoff defining "sparse", distribution of the
    largest sparse area produced by chance). The area distribution is what gives
    each observed void a p-value that already accounts for having searched the
    whole map for the emptiest spot.
    """
    rng = np.random.default_rng(_RNG_SEED)
    n = xy.shape[0]
    interior_area = max(int(inside.sum()), 1)

    null_fields: list[np.ndarray] = []
    for _ in range(sims):
        sample = _uniform_in_hull(n, xy, rng)
        field, _, _ = _density_grid(sample, bw=bw)
        null_fields.append(_normalise(field, inside))

    cutoff = float(np.percentile(
        np.concatenate([f[inside] for f in null_fields]), _SPARSE_QUANTILE
    ))
    max_areas = np.array([
        max((c.sum() for c in _components(field, inside, cutoff)), default=0) / interior_area
        for field in null_fields
    ])
    return cutoff, max_areas


def _p_value(area: float, null_max_areas: np.ndarray) -> float:
    """Monte Carlo p: how often chance alone produced a void at least this big.

    The +1 in numerator and denominator is the standard correction that keeps
    the test valid — it is impossible to report p = 0 from a finite number of
    replicates, and pretending otherwise would overstate every result.
    """
    exceeded = int((null_max_areas >= area).sum())
    return round((1 + exceeded) / (1 + len(null_max_areas)), 4)


def _enclosure(component: np.ndarray, inside: np.ndarray) -> float:
    """Fraction of the void's border ring that is inside the literature.

    1.0 means the void is completely surrounded by published work — a hole in
    the middle of a field. Low values mean it opens onto the unexplored rim,
    which is a much weaker claim.
    """
    from scipy.ndimage import binary_dilation

    ring = binary_dilation(component, iterations=2) & ~component
    if ring.sum() == 0:
        return 0.0
    return float((ring & inside).sum() / ring.sum())


# ---------------------------------------------------------------------------
# Naming voids from the papers that surround them
# ---------------------------------------------------------------------------
def _distinctive_terms(tfidf, vocabulary, rows: list[int], k: int = 6) -> list[str]:
    """Terms that separate this subset from the rest of the corpus."""
    if tfidf is None or len(rows) == 0:
        return []
    n = tfidf.shape[0]
    others = [i for i in range(n) if i not in set(rows)]
    subset_mean = np.asarray(tfidf[rows].mean(axis=0)).ravel()
    other_mean = (
        np.asarray(tfidf[others].mean(axis=0)).ravel() if others else np.zeros_like(subset_mean)
    )
    lift = subset_mean - other_mean
    top = np.argsort(lift)[::-1][: k * 3]
    terms, seen = [], set()
    for idx in top:
        if lift[idx] <= 0:
            break
        term = str(vocabulary[idx])
        # Skip a bigram whose words we already reported as unigrams.
        head = term.split()[0]
        if head in seen:
            continue
        seen.add(head)
        terms.append(term)
        if len(terms) >= k:
            break
    return terms


def _flanks(embeddings: np.ndarray, rows: list[int]) -> tuple[list[int], list[int]]:
    """Split the bordering papers into the two literatures either side of the void."""
    if len(rows) < 4:
        return rows, []
    from sklearn.cluster import KMeans

    sub = embeddings[rows]
    km = KMeans(n_clusters=2, n_init=10, random_state=0).fit(sub)
    a = [r for r, lab in zip(rows, km.labels_, strict=True) if lab == 0]
    b = [r for r, lab in zip(rows, km.labels_, strict=True) if lab == 1]
    return (a, b) if a and b else (rows, [])


def _cluster_corpus(embeddings: np.ndarray, tfidf, vocabulary) -> tuple[np.ndarray, list[dict]]:
    """Cluster the corpus and name each cluster by its distinctive vocabulary."""
    from sklearn.cluster import KMeans
    from sklearn.metrics import silhouette_score

    n = embeddings.shape[0]
    if n < 4:
        return np.zeros(n, dtype=int), [{"id": 0, "name": "corpus", "size": n, "terms": []}]

    best_score, best_labels = -1.0, None
    for k in range(2, min(7, n)):
        labels = KMeans(n_clusters=k, n_init=10, random_state=0).fit_predict(embeddings)
        if len(set(labels)) < 2:
            continue
        score = silhouette_score(embeddings, labels)
        if score > best_score:
            best_score, best_labels = score, labels
    if best_labels is None:
        best_labels = np.zeros(n, dtype=int)

    clusters = []
    for cid in sorted(set(best_labels.tolist())):
        rows = [i for i, lab in enumerate(best_labels) if lab == cid]
        terms = _distinctive_terms(tfidf, vocabulary, rows, k=4)
        clusters.append({
            "id": int(cid),
            "name": " / ".join(terms[:2]) if terms else f"cluster {cid + 1}",
            "size": len(rows),
            "terms": terms,
            "silhouette": round(float(best_score), 3),
        })
    return best_labels, clusters


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------
def build_gap_map(papers: list[dict], question: str = "",
                  embedding: EmbeddingResult | None = None) -> dict:
    """Compute the gap map for a corpus.

    Pure CPU and safe to run in a worker thread. `embedding` is produced by the
    async `embed_corpus` and passed in, so network I/O for dense embeddings
    happens on the event loop rather than blocking a thread pool. Omit it and
    the lexical provider runs inline, which is what the tests do.

    Every field in the return value is derived from the corpus. Nothing here is
    a template, and nothing is invented. If the corpus cannot support a
    conclusion, the corresponding field says so rather than guessing.
    """
    from scipy.spatial import cKDTree
    from sklearn.manifold import trustworthiness
    from sklearn.metrics.pairwise import cosine_distances

    from .embeddings import EmbeddingResult, TfidfEmbeddingProvider

    n = len(papers)
    if n < 3:
        return {
            "question": question,
            "status": "corpus_too_small",
            "n_papers": n,
            "message": (
                f"{n} paper{'s' if n != 1 else ''} is not a literature. "
                f"Ingest at least {MIN_PAPERS_FOR_VOIDS} before the density of the "
                "field means anything — below that, any 'gap' is just missing data."
            ),
            "graph": {"nodes": [], "edges": []},
            "clusters": [],
            "voids": [],
        }

    # Only now is it safe to vectorise: below three papers there is no
    # vocabulary to fit and no geometry to compute.
    if embedding is None:
        provider = TfidfEmbeddingProvider()
        vectors, tfidf, vocabulary = provider.embed([_document(p) for p in papers])
        embedding = EmbeddingResult(
            vectors=vectors, provider=provider.name, tfidf=tfidf, vocabulary=vocabulary,
        )

    embeddings = embedding.vectors
    distances = cosine_distances(embeddings)
    coords, variance_retained = classical_mds(distances)
    xy = _to_unit_square(coords)

    # How much should anyone trust this picture? Neighbourhood preservation of
    # the 2D projection, on [0,1]. Reported to the user, not hidden.
    # sklearn requires n_neighbors < n_samples / 2 for the measure to be defined.
    n_neighbors = max(1, min(10, (n - 1) // 2))
    trust = float(trustworthiness(embeddings, xy, n_neighbors=n_neighbors, metric="cosine"))

    tfidf = embedding.tfidf
    vocabulary = embedding.vocabulary
    labels, clusters = _cluster_corpus(embeddings, tfidf, vocabulary)

    nodes = [
        {
            "id": p.get("external_id") or f"n{i}",
            "index": i,
            "label": (p.get("title") or "")[:140],
            "x": round(float(xy[i, 0]), 4),
            "y": round(float(xy[i, 1]), 4),
            "cluster": int(labels[i]),
            "year": int(p.get("year") or 0),
            "citations": int(p.get("citation_count") or 0),
            "url": p.get("url") or "",
            "has_full_text": bool(p.get("full_text")),
        }
        for i, p in enumerate(papers)
    ]

    # Edges connect genuine nearest neighbours in embedding space — a mutual
    # k-NN graph, not "these two share an arXiv category".
    edges = _knn_edges(distances, nodes, k=3)

    result = {
        "question": question,
        "status": "ok",
        "n_papers": n,
        "graph": {"nodes": nodes, "edges": edges},
        "clusters": clusters,
        "voids": [],
        "method": {
            "embedding": embedding.provider,
            "embedding_is_semantic": "voyage" in embedding.provider,
            "projection": "classical MDS (Torgerson) on cosine distance",
            "density": "Gaussian KDE, bandwidth from median nearest-neighbour distance",
            "trustworthiness": round(trust, 3),
            "variance_retained_2d": round(variance_retained, 3),
            "n_neighbors": n_neighbors,
            "notes": list(embedding.notes),
            "degraded": embedding.degraded,
            "degraded_reason": embedding.degraded_reason,
        },
    }

    if n < MIN_PAPERS_FOR_VOIDS:
        result["status"] = "map_only"
        result["message"] = (
            f"Mapped {n} papers, but void detection needs at least "
            f"{MIN_PAPERS_FOR_VOIDS}. With fewer, sparse regions are indistinguishable "
            "from an incomplete search."
        )
        return result

    if trust < MIN_TRUSTWORTHINESS:
        result["status"] = "projection_unreliable"
        result["message"] = (
            f"The 2D projection preserves only {trust:.0%} of the corpus's "
            "neighbourhood structure, so empty regions on this map are more likely "
            "projection artefacts than real gaps. This usually means the corpus spans "
            "several unrelated subfields — narrow the question, or ingest more papers "
            "in the area you actually care about."
        )
        return result

    raw_density, axis, bw = _density_grid(xy)
    inside = _hull_mask(xy)
    if inside.sum() == 0:
        result["status"] = "degenerate_layout"
        result["message"] = (
            "The corpus projects onto a line — every paper is a variation on one "
            "theme, so there is no interior for a gap to sit in. Ingest work from "
            "an adjacent area to give the map a second dimension."
        )
        return result

    # Relative density: a multiple of this map's own mean interior density, so
    # the null comparison is about arrangement rather than overall scale.
    density = _normalise(raw_density, inside)
    cutoff, null_max_areas = _null_envelope(xy, inside, bw)
    components = _components(density, inside, cutoff)

    tree = cKDTree(xy)
    interior_density = density[inside]
    median_density = float(np.median(interior_density)) if interior_density.size else 0.0
    interior_area = max(int(inside.sum()), 1)

    voids = []
    for component in components:
        ys, xs = np.nonzero(component)
        cx = float(axis[xs].mean())
        cy = float(axis[ys].mean())
        area_frac = float(component.sum() / interior_area)
        p_value = _p_value(area_frac, null_max_areas)
        if p_value > VOID_ALPHA:
            # Chance alone produces holes this big in a structureless field.
            # Reporting it would be exactly the fabrication this replaced.
            continue
        enclosure = _enclosure(component, inside)

        # Papers bordering the void, in projection space.
        radius = float(np.sqrt(area_frac * inside.sum()) / _GRID) + 0.10
        border_rows = sorted(tree.query_ball_point([cx, cy], r=radius))
        if len(border_rows) < 2:
            _, nearest = tree.query([cx, cy], k=min(6, n))
            border_rows = sorted(np.atleast_1d(nearest).tolist())

        nearest_d, _ = tree.query([cx, cy], k=1)
        void_density = float(density[component].mean())

        flank_a, flank_b = _flanks(embeddings, border_rows)
        terms_a = _distinctive_terms(tfidf, vocabulary, flank_a, k=4)
        terms_b = _distinctive_terms(tfidf, vocabulary, flank_b, k=4)

        voids.append({
            "id": f"void-{len(voids) + 1}",
            "centroid": {"x": round(cx, 4), "y": round(cy, 4)},
            "area_fraction": round(area_frac, 4),
            "p_value": p_value,
            "enclosure": round(enclosure, 3),
            "density_ratio": round(void_density / median_density, 3) if median_density else None,
            "distance_to_nearest_paper": round(float(nearest_d), 4),
            "bordering_paper_indices": [int(r) for r in border_rows],
            "bordering_papers": [
                {"index": int(r), "title": (papers[r].get("title") or "")[:140],
                 "year": int(papers[r].get("year") or 0)}
                for r in border_rows[:8]
            ],
            "flank_a_terms": terms_a,
            "flank_b_terms": terms_b,
            "cell_count": int(component.sum()),
            "grid": _component_cells(component, axis),
        })

    # Separate the two kinds of emptiness. A bounded hole inside one worked
    # literature is a gap. A wide unenclosed channel is two literatures that
    # never met — Burt's structural hole — which is a finding of its own and
    # deserves its own name rather than being sold as the same thing.
    interior, channels = [], []
    for void in voids:
        wide_open = (
            void["area_fraction"] > MAX_INTERIOR_VOID_AREA
            or void["enclosure"] < MIN_INTERIOR_ENCLOSURE
        )
        (channels if wide_open else interior).append(void)

    for void in interior:
        void["kind"] = "interior_void"
    for void in channels:
        void["kind"] = "unbridged_channel"

    interior.sort(key=lambda v: (v["p_value"], -v["enclosure"]))
    channels.sort(key=lambda v: (v["p_value"], -v["area_fraction"]))

    result["voids"] = interior[:6]
    result["channels"] = channels[:3]
    result["density_field"] = _downsample_field(density, inside)
    # The smallest void this corpus could possibly have shown as significant.
    # Reporting it turns "we found nothing" into a quantified statement — the
    # difference between "there is no gap" and "any gap here is smaller than we
    # can see", which are very different things to tell someone writing a grant.
    detection_limit = float(np.percentile(null_max_areas, 100 * (1 - VOID_ALPHA)))
    result["null_model"] = {
        "test": "Monte Carlo envelope against complete spatial randomness in the hull",
        "simulations": _NULL_SIMS,
        "alpha": VOID_ALPHA,
        "statistic": "largest connected sparse area",
        "candidates_tested": len(components),
        "candidates_significant": len(voids),
        "detection_limit_area_fraction": round(detection_limit, 4),
        "detection_limit_note": (
            f"With {n} papers at this spacing, a void must cover more than "
            f"{detection_limit:.1%} of the mapped field to be distinguishable from "
            "chance. Anything smaller is invisible to this corpus — ingest more "
            "papers in the region to resolve it."
        ),
    }

    if not voids:
        result["status"] = "no_significant_voids"
        result["interpretation"] = (
            f"No region in this corpus of {n} papers is emptier than random scatter would "
            f"produce (tested {len(components)} candidate regions against {_NULL_SIMS} "
            "simulations). The literature here is evenly worked. That is a real finding — "
            "it means the obvious openings in this framing are already taken, and the "
            "answer is to reframe the question or widen the corpus, not to keep staring "
            "at this map."
        )
    elif not interior:
        result["status"] = "fragmented_corpus"
        result["interpretation"] = (
            f"This corpus is not one literature — it is {len(clusters)} that barely overlap, "
            "separated by empty space no paper occupies. There is no interior gap to point "
            "at because there is no connected interior. The opening here is the bridge "
            "itself: work that is legible to both sides at once. Check the flanking "
            "vocabularies below and confirm the two fields genuinely address the same "
            "problem before treating this as an opportunity — often the space between two "
            "literatures is empty for a good reason."
        )
    else:
        result["interpretation"] = (
            f"{len(interior)} bounded region{'s' if len(interior) != 1 else ''} inside this "
            f"literature {'are' if len(interior) != 1 else 'is'} significantly emptier than "
            f"chance (p < {VOID_ALPHA}), from {len(components)} candidates across {n} papers "
            f"in {len(clusters)} clusters. Low density means nobody in this corpus published "
            "there — which can mean the question is open, or that it was tried and failed "
            "and never written up, or that your search missed it. The bordering papers are "
            "listed so you can check which."
        )
    if channels:
        result["interpretation"] += (
            f" Separately, {len(channels)} unbridged channel"
            f"{'s' if len(channels) != 1 else ''} between clusters — literatures in this "
            "corpus with no work connecting them."
        )

    result["caveat"] = (
        "Sparsity is a property of the corpus you ingested, not of the field. Widen the "
        "search and a void can close. A significant p-value says the hole is unlikely to "
        "be a sampling accident — it does not say anything valuable is in it."
    )
    return result


def _knn_edges(distances: np.ndarray, nodes: list[dict], k: int = 3) -> list[dict]:
    """Mutual k-nearest-neighbour graph in embedding space."""
    n = distances.shape[0]
    k = max(1, min(k, n - 1))
    neighbours = {i: set(np.argsort(distances[i])[1 : k + 1].tolist()) for i in range(n)}
    edges = []
    for i in range(n):
        for j in neighbours[i]:
            if j > i and i in neighbours[j]:
                edges.append({
                    "source": nodes[i]["id"],
                    "target": nodes[j]["id"],
                    "similarity": round(float(1 - distances[i, j]), 3),
                })
    return edges


def _component_cells(component: np.ndarray, axis: np.ndarray) -> list[dict]:
    """The void's cells as grid rectangles the UI can fill.

    Every cell is emitted, not every other one. Subsampling looked like a
    payload saving but forced the renderer to draw each rect at double size to
    cover the holes, which overlapped its neighbours and produced visible seams
    and a blocky edge. At full resolution the rects tile exactly.
    """
    step = float(axis[1] - axis[0])
    ys, xs = np.nonzero(component)
    return [
        {"x": round(float(axis[x]), 4), "y": round(float(axis[y]), 4), "w": round(step, 4)}
        for y, x in zip(ys, xs, strict=True)
    ]


def _downsample_field(density: np.ndarray, inside: np.ndarray, res: int = 28) -> list[list[float]]:
    """A coarse, normalised density field for the UI to shade."""
    factor = max(1, density.shape[0] // res)
    trimmed = density[: factor * res, : factor * res]
    coarse = trimmed.reshape(res, factor, res, factor).mean(axis=(1, 3))
    hi = float(coarse.max()) or 1.0
    return [[round(float(v / hi), 3) for v in row] for row in coarse]

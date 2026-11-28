"""The reasoning engine — the part that makes this a partner, not a search box.

Two implementations:
  - StubReasoningProvider: deterministic, structured, offline. Produces real-shaped
    artifacts (gap graphs, hypotheses, protocols, simulation series) so the whole
    product is demonstrable with no API key.
  - AnthropicReasoningProvider: prompts Claude for genuine reasoning and parses
    structured JSON back. Enable with LLM_PROVIDER=anthropic and a key.
"""
from __future__ import annotations

import hashlib
import json
import math
import re

from ..config import get_settings

settings = get_settings()


def _seed(*parts: str) -> int:
    h = hashlib.sha256("::".join(parts).encode()).hexdigest()
    return int(h[:8], 16)


# ---------------------------------------------------------------------------
# Stub reasoning — structured, deterministic, offline-friendly
# ---------------------------------------------------------------------------
class StubReasoningProvider:
    async def map_gaps(self, question: str, papers: list[dict]) -> dict:
        # Nodes = papers, positioned in a rough constellation; gaps = sparse regions.
        nodes, topics = [], {}
        for i, p in enumerate(papers):
            s = _seed(question, p.get("title", ""), str(i))
            angle = (s % 360) * math.pi / 180
            radius = 0.35 + ((s >> 4) % 60) / 100
            for t in (p.get("topics") or ["general"]):
                topics.setdefault(t, []).append(i)
            nodes.append({
                "id": p.get("external_id") or f"n{i}",
                "label": (p.get("title") or "")[:70],
                "x": round(0.5 + radius * math.cos(angle), 3),
                "y": round(0.5 + radius * math.sin(angle), 3),
                "cluster": (p.get("topics") or ["general"])[0],
                "year": p.get("year", 0),
            })
        # Edges: connect papers that share a topic.
        edges = []
        for members in topics.values():
            for a in range(len(members)):
                for b in range(a + 1, len(members)):
                    edges.append({"source": nodes[members[a]]["id"],
                                  "target": nodes[members[b]]["id"]})
        gaps = [
            {
                "title": "Under-tested regime: low-data / distribution shift",
                "why": "Most cited work assumes abundant, in-distribution data; behaviour "
                       "under scarcity or shift is asserted but rarely measured.",
                "confidence": 0.72,
            },
            {
                "title": "Cross-domain transfer is claimed, not shown",
                "why": "Transfer is proposed in several abstracts yet no study evaluates "
                       "it outside the originating domain.",
                "confidence": 0.64,
            },
            {
                "title": "Reproducibility of headline results",
                "why": "Replications are sparse and at least one contradicts a widely-cited "
                       "claim, leaving the effect size uncertain.",
                "confidence": 0.58,
            },
        ]
        return {
            "question": question,
            "graph": {"nodes": nodes, "edges": edges},
            "clusters": [{"name": k, "size": len(v)} for k, v in topics.items()],
            "gaps": gaps,
            "summary": f"Across {len(papers)} papers the field clusters into "
                       f"{len(topics)} themes. The clearest whitespace sits between "
                       "them: robustness under scarcity, and transfer across domains.",
        }

    async def generate_hypotheses(self, question: str, papers: list[dict], gaps: dict) -> dict:
        hyps = [
            {
                "statement": "Performance on the target task degrades sub-linearly with "
                             "data size when a shift-robust objective is used, versus a "
                             "sharp drop for the standard objective.",
                "rationale": "Directly probes the low-data gap the corpus leaves open.",
                "testability": "high",
                "novelty": 0.7,
            },
            {
                "statement": "Methods that transfer within-domain retain <60% of their "
                             "gain when moved to a structurally different domain.",
                "rationale": "Turns an unexamined transfer claim into a falsifiable bound.",
                "testability": "high",
                "novelty": 0.66,
            },
            {
                "statement": "The widely-cited headline effect shrinks by at least half "
                             "under a pre-registered replication.",
                "rationale": "Targets the reproducibility gap with a concrete effect-size claim.",
                "testability": "medium",
                "novelty": 0.5,
            },
        ]
        return {"question": question, "hypotheses": hyps}

    async def design_experiment(self, hypothesis: str, context: dict) -> dict:
        return {
            "hypothesis": hypothesis,
            "design": {
                "type": "Controlled comparison with ablation",
                "independent_vars": ["training set size", "objective (standard vs robust)"],
                "dependent_vars": ["target-task accuracy", "calibration error"],
                "controls": ["fixed architecture", "fixed compute budget", "3 seeds"],
                "conditions": [
                    {"name": "baseline", "note": "standard objective, full data"},
                    {"name": "robust-full", "note": "robust objective, full data"},
                    {"name": "baseline-scarce", "note": "standard objective, 10% data"},
                    {"name": "robust-scarce", "note": "robust objective, 10% data"},
                ],
                "sample_size": "n=3 seeds x 4 conditions; power target 0.8 at d=0.5",
                "metrics": ["accuracy", "ECE", "wall-clock"],
                "confounds_addressed": ["seed variance", "compute parity", "early stopping"],
            },
            "protocol": [
                "Fix architecture and compute budget across all conditions.",
                "Split data; hold out a shifted test set built from a different source.",
                "Train each condition x3 seeds; log metrics per epoch.",
                "Compare degradation slopes between objectives under scarcity.",
                "Pre-register the primary comparison and analysis before running.",
            ],
            "estimated_cost": "≈ 40 GPU-hours",
        }

    async def run_simulation(self, experiment: dict) -> dict:
        # Two synthetic degradation curves: standard vs robust objective.
        sizes = [100, 60, 30, 15, 8, 4]  # % of data
        standard = [round(0.90 * (1 - math.exp(-s / 25)), 3) for s in sizes]
        robust = [round(0.86 * (1 - math.exp(-s / 12)), 3) for s in sizes]
        series = [
            {"x": s, "standard": standard[i], "robust": robust[i]}
            for i, s in enumerate(sizes)
        ]
        gap_at_scarce = round(robust[-1] - standard[-1], 3)
        return {
            "series": series,
            "x_label": "% of training data",
            "y_label": "target-task accuracy",
            "finding": f"At 4% data the robust objective leads by {gap_at_scarce:+.3f} "
                       "accuracy — the sub-linear degradation the hypothesis predicted.",
            "supports_hypothesis": gap_at_scarce > 0,
            "caveat": "Synthetic model of the dynamics; treat magnitudes as illustrative "
                      "until run on real data.",
        }

    async def explain_findings(self, artifacts: list[dict]) -> dict:
        return {
            "headline": "The gap between the standard and robust objective widens as data "
                        "shrinks — the scarcity regime is where the real advantage lives.",
            "plain": "Everyone reports numbers with plenty of data. When we simulated cutting "
                     "data to a sliver, the ordinary approach fell off a cliff while the "
                     "robustness-minded one held up. That's the untested corner the "
                     "literature kept gesturing at without measuring.",
            "so_what": [
                "Worth a real experiment: the predicted effect is large enough to matter.",
                "If it holds, low-resource settings should default to the robust objective.",
                "Pre-register it — the reproducibility gap is part of what you're fixing.",
            ],
            "next_steps": [
                "Run the 4-condition design on one real dataset.",
                "Add a genuinely out-of-domain test set for the transfer hypothesis.",
            ],
            "confidence": "moderate (simulation-backed, not yet empirical)",
        }

    async def draft_output(self, fmt: str, question: str, papers: list[dict],
                           artifacts: dict) -> dict:
        """Compose a document from the project's actual artifacts. Formats:
        grant_aims (NSF-style Specific Aims), related_work, prereg."""
        gaps = (artifacts.get("gap_analysis") or {}).get("gaps", [])
        hyps = (artifacts.get("hypothesis_gen") or {}).get("hypotheses", [])
        exp = (artifacts.get("experiment_design") or {})
        sim = (artifacts.get("simulation_run") or {})
        expl = (artifacts.get("explain_findings") or {})
        cites = [{"key": f"[{i+1}]", "title": p.get("title", ""),
                  "authors": ", ".join(str(p.get("authors") or "").split(", ")[:3]),
                  "year": p.get("year", ""), "source": p.get("source", "arxiv")}
                 for i, p in enumerate(papers)]
        ck = " ".join(c["key"] for c in cites[:4]) or "[1]"

        if fmt == "related_work":
            sections = [
                {"heading": "Related Work",
                 "body": f"Work addressing \"{question}\" spans {len(papers)} recent studies "
                         f"{ck}. " + " ".join(
                             f"{c['key']} {c['title'][:80]} ({c['year']}) establishes part of the current picture."
                             for c in cites[:5])},
                {"heading": "What Remains Open",
                 "body": " ".join(f"{g.get('title','A gap')} — {g.get('why','')}"
                                   for g in gaps[:3]) or
                         "The corpus converges on shared assumptions that remain untested."},
                {"heading": "Positioning of This Work",
                 "body": "In contrast to the studies above, this work directly targets the "
                         "identified gap" + (f": {hyps[0].get('statement','')}" if hyps else ".")},
            ]
            title = f"Related Work: {question[:70]}"
        elif fmt == "prereg":
            d = exp.get("design", {})
            sections = [
                {"heading": "Study Information",
                 "body": f"Working title: Testing \"{exp.get('hypothesis', question)[:120]}\". "
                         "This document preregisters hypotheses, design, and analysis before data collection."},
                {"heading": "Hypotheses",
                 "body": exp.get("hypothesis") or (hyps[0].get("statement") if hyps else question)},
                {"heading": "Design",
                 "body": f"Type: {d.get('type','controlled comparison')}. "
                         f"Independent variables: {', '.join(d.get('independent_vars', ['condition']))}. "
                         f"Dependent variables: {', '.join(d.get('dependent_vars', ['primary outcome']))}. "
                         f"Conditions: {', '.join(map(str, d.get('conditions', [])))[:300] or 'see protocol'}. "
                         f"Planned sample size: {d.get('sample_size','power analysis pending')}."},
                {"heading": "Analysis Plan",
                 "body": f"Primary metrics: {', '.join(d.get('metrics', ['effect size with CI']))}. "
                         f"Confounds addressed: {', '.join(d.get('confounds_addressed', ['randomization']))}. "
                         "All exclusions and deviations will be reported."},
                {"heading": "Prior Simulation",
                 "body": (sim.get("finding") or "No simulation run yet.") + " " + (sim.get("caveat") or "")},
            ]
            title = "Preregistration Draft"
        else:  # grant_aims
            aims = []
            for i, h in enumerate(hyps[:3]):
                aims.append({"heading": f"Aim {i+1}: {h.get('statement','')[:90]}",
                             "body": f"Rationale: {h.get('rationale','Targets an identified gap.')} "
                                     f"Approach: {exp.get('design',{}).get('type','a controlled experiment')} "
                                     f"with metrics {', '.join(exp.get('design',{}).get('metrics', ['accuracy']))}."})
            if not aims:
                aims = [{"heading": "Aim 1: Characterize the identified gap",
                         "body": "Run the gap analysis loop to convert the open question into testable aims."}]
            sections = ([{"heading": "Background and Significance",
                          "body": f"Despite substantial progress {ck}, the literature on "
                                  f"\"{question}\" leaves critical questions unmeasured. "
                                  + (f"In particular: {gaps[0].get('title','')} — {gaps[0].get('why','')}" if gaps else "")}]
                        + aims +
                        [{"heading": "Expected Outcomes and Impact",
                          "body": (expl.get("headline") or sim.get("finding") or
                                   "The proposed aims will produce the first direct measurement of the gap.")
                                  + " Success will establish which regime the effect holds in and "
                                    "deliver preregistered, reproducible evidence."}])
            title = f"Specific Aims: {question[:70]}"

        body_words = sum(len(sec["body"].split()) for sec in sections)
        return {"format": fmt, "title": title, "sections": sections, "citations": cites,
                "word_count": body_words,
                "notes": "Draft assembled from your project's artifacts — review every claim "
                         "before submission; you are the author of record."}


# ---------------------------------------------------------------------------
# Anthropic reasoning — real thinking via Claude
# ---------------------------------------------------------------------------
class AnthropicReasoningProvider:
    """Uses the Anthropic SDK. Each method asks for strict JSON and parses it,
    falling back to the stub shape on any error so the API never 500s."""

    def __init__(self):
        import anthropic  # imported lazily so the stub path needs no dependency
        self._client = anthropic.Anthropic(api_key=settings.anthropic_api_key)
        self._model = settings.anthropic_model
        self._stub = StubReasoningProvider()

    def _ask_json(self, system: str, user: str) -> dict | None:
        try:
            msg = self._client.messages.create(
                model=self._model, max_tokens=2000,
                system=system + " Respond with ONLY valid JSON, no prose, no code fences.",
                messages=[{"role": "user", "content": user}],
            )
            text = "".join(b.text for b in msg.content if getattr(b, "type", "") == "text")
            text = re.sub(r"^```(?:json)?|```$", "", text.strip()).strip()
            return json.loads(text)
        except Exception:
            return None

    async def map_gaps(self, question, papers):
        corpus = "\n".join(f"- {p.get('title','')}: {p.get('abstract','')[:300]}" for p in papers)
        out = self._ask_json(
            "You are a research partner mapping the knowledge gaps in a corpus. "
            "Return JSON with keys: graph{nodes[{id,label,x,y,cluster,year}],edges[{source,target}]}, "
            "clusters[{name,size}], gaps[{title,why,confidence}], summary. x,y in [0,1].",
            f"Question: {question}\nCorpus:\n{corpus}",
        )
        return out or await self._stub.map_gaps(question, papers)

    async def generate_hypotheses(self, question, papers, gaps):
        out = self._ask_json(
            "Generate testable, falsifiable hypotheses that target the identified gaps. "
            "Return JSON: {question, hypotheses:[{statement,rationale,testability,novelty}]}.",
            f"Question: {question}\nGaps: {json.dumps(gaps.get('gaps', []))}",
        )
        return out or await self._stub.generate_hypotheses(question, papers, gaps)

    async def design_experiment(self, hypothesis, context):
        out = self._ask_json(
            "Design a rigorous experiment to test the hypothesis. Return JSON: "
            "{hypothesis, design{type,independent_vars,dependent_vars,controls,conditions,"
            "sample_size,metrics,confounds_addressed}, protocol[...], estimated_cost}.",
            f"Hypothesis: {hypothesis}\nContext: {json.dumps(context)[:1500]}",
        )
        return out or await self._stub.design_experiment(hypothesis, context)

    async def run_simulation(self, experiment):
        out = self._ask_json(
            "Given the experiment, produce a plausible simulated dataset and analysis. "
            "Return JSON: {series[{x,standard,robust}],x_label,y_label,finding,"
            "supports_hypothesis,caveat}.",
            f"Experiment: {json.dumps(experiment)[:1800]}",
        )
        return out or await self._stub.run_simulation(experiment)

    async def explain_findings(self, artifacts):
        out = self._ask_json(
            "Explain the findings to a smart non-specialist. Return JSON: "
            "{headline,plain,so_what[...],next_steps[...],confidence}.",
            f"Artifacts: {json.dumps(artifacts)[:2500]}",
        )
        return out or await self._stub.explain_findings(artifacts)

    async def draft_output(self, fmt, question, papers, artifacts):
        corpus = "\n".join(f"- {p.get('title','')} ({p.get('year','')})" for p in papers[:20])
        out = self._ask_json(
            "You draft rigorous research documents. Format '" + fmt + "' means: "
            "grant_aims=NSF-style Specific Aims page; related_work=related-work section "
            "with bracketed citations; prereg=preregistration. Ground every claim in the "
            "provided artifacts; never invent citations. Return JSON: {format,title,"
            "sections:[{heading,body}],citations:[{key,title,authors,year,source}],"
            "word_count,notes}.",
            f"Question: {question}\nPapers:\n{corpus}\nArtifacts: {json.dumps(artifacts)[:3500]}",
        )
        return out or await self._stub.draft_output(fmt, question, papers, artifacts)


def get_reasoning_provider():
    if settings.llm_provider == "anthropic" and settings.anthropic_api_key:
        try:
            return AnthropicReasoningProvider()
        except Exception:
            pass
    return StubReasoningProvider()

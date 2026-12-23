import pytest
import torch
from torchmetrics.functional.classification import binary_auroc

from nexus_kpi.metrics.gini import BinaryGini
from nexus_kpi.metrics.ks import BinaryKS
from nexus_kpi.metrics.lift import TopFractionCapture, TopFractionLift


def run(metric, scores, labels, batches=1):
    scores, labels = torch.tensor(scores, dtype=torch.float32), torch.tensor(labels)
    for s, t in zip(scores.chunk(batches), labels.chunk(batches), strict=True):
        metric.update(s, t)
    return float(metric.compute())


PERFECT = ([0.1, 0.2, 0.3, 0.7, 0.8, 0.9], [0, 0, 0, 1, 1, 1])


def test_perfect_model():
    assert run(BinaryKS(), *PERFECT) == pytest.approx(1.0)
    assert run(BinaryGini(), *PERFECT) == pytest.approx(1.0)
    assert run(TopFractionLift(fraction=0.5), *PERFECT) == pytest.approx(2.0)
    assert run(TopFractionCapture(fraction=0.5), *PERFECT) == pytest.approx(1.0)


def test_constant_score_separates_nothing():
    assert run(BinaryKS(), [0.5] * 4, [0, 1, 0, 1]) == pytest.approx(0.0)
    assert run(BinaryGini(), [0.5] * 4, [0, 1, 0, 1]) == pytest.approx(0.0)


def test_random_scores_are_near_zero_and_gini_matches_auc():
    generator = torch.Generator().manual_seed(0)
    scores = torch.rand(20000, generator=generator)
    labels = torch.randint(0, 2, (20000,), generator=generator)
    ks, gini = BinaryKS(), BinaryGini()
    ks.update(scores, labels)
    gini.update(scores, labels)
    assert float(ks.compute()) < 0.03
    assert float(gini.compute()) == pytest.approx(2 * float(binary_auroc(scores, labels)) - 1)


def test_batches_give_the_same_answer_as_one_pass():
    scores = [0.9, 0.2, 0.65, 0.4, 0.8, 0.1, 0.55, 0.3]
    labels = [1, 0, 0, 1, 1, 0, 1, 0]
    assert run(BinaryKS(), scores, labels, batches=4) == pytest.approx(
        run(BinaryKS(), scores, labels)
    )


def test_top_fraction_reads_the_highest_scores():
    # Top 25% of 8 rows = the two highest scores, both events; 4 events in all.
    scores = [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2]
    labels = [1, 1, 0, 1, 0, 1, 0, 0]
    assert run(TopFractionLift(fraction=0.25), scores, labels) == pytest.approx(2.0)
    assert run(TopFractionCapture(fraction=0.25), scores, labels) == pytest.approx(0.5)


def test_fraction_must_be_a_share():
    with pytest.raises(ValueError, match="fraction"):
        TopFractionLift(fraction=0)

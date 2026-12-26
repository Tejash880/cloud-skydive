from cloud_skydive.control.layer1_cdp import prune_ax_tree
from cloud_skydive.control.layer3_vision import (
    EXACT_BATCH_SKIP_MESSAGE,
    execute_vision_batch_sequential,
    validate_ga_image_dimensions,
)
from cloud_skydive.control.verifier import VerificationFunnel


def test_ga_image_dimension_guard() -> None:
    assert validate_ga_image_dimensions(1280, 800)[0] is True
    assert validate_ga_image_dimensions(2600, 1200)[0] is False
    assert validate_ga_image_dimensions(2100, 1000, image_count=21)[0] is False


def test_sequential_batch_exact_error_contract() -> None:
    blocks = [{"id": "b1"}, {"id": "b2"}, {"id": "b3"}]

    def run(block: dict[str, object]) -> str:
        if block["id"] == "b2":
            raise RuntimeError("element detached")
        return "clicked"

    res = execute_vision_batch_sequential(blocks, run)
    assert res[0].is_error is False
    assert res[1].is_error is True
    assert res[2].is_error is True
    assert res[2].content == EXACT_BATCH_SKIP_MESSAGE


def test_ax_tree_pruning_and_verification_funnel() -> None:
    raw = [
        {"nodeId": "1", "role": {"value": "generic"}, "name": {"value": "wrapper"}},
        {"nodeId": "2", "role": {"value": "button"}, "name": {"value": "Export CSV"}, "bounds": {"x": 640, "y": 310, "w": 100, "h": 36}},
        {"nodeId": "3", "ignored": True, "role": {"value": "button"}, "name": {"value": "Hidden"}},
    ]
    pruned = prune_ax_tree(raw)
    assert len(pruned) == 1
    assert pruned[0].name == "Export CSV"

    funnel = VerificationFunnel()
    assert funnel.verify(structural_changed=True, phash_changed=False).tokens_burned == 0
    assert funnel.verify(structural_changed=False, phash_changed=True).step_resolved == "phash_diff"
    assert funnel.verify(structural_changed=False, phash_changed=False).needs_visual_reground is True

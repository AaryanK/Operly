from packages.agent_runtime.generic_agent_api import alias,map_receipts
import pytest


def test_receipt_translation_only_for_exact_delegated_capabilities():
    approved={"workflow.list","tasks.list"}
    response={"successful_tools":[alias("ext_operly","workflow.list"),"ext_other_write","web_search"],
              "execution_receipts":{"tool_names":[alias("ext_operly","tasks.list")]}}
    mapped=map_receipts(response,approved)
    assert mapped["successful_tools"]==["operly_workflow_list","web_search"]
    assert mapped["execution_receipts"]["tool_names"]==["operly_tasks_list"]


def test_missing_receipt_is_not_success():
    with pytest.raises(RuntimeError):
        map_receipts({"successful_tools":[]},{"workflow.list"})

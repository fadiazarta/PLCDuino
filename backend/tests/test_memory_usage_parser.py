from server import _parse_memory_usage


def test_parse_memory_usage_extracts_flash_and_sram():
    compile_result = {
        "stdout": (
            "Sketch uses 12,345 bytes (38%) of program storage space. "
            "Maximum is 32,256 bytes.\n"
            "Global variables use 1,111 bytes (54%) of dynamic memory, "
            "leaving 937 bytes for local variables. maximum is 2,048 bytes.\n"
        ),
        "stderr": "",
    }
    parsed = _parse_memory_usage(compile_result)
    assert parsed is not None
    assert parsed["flash"]["used"] == 12345
    assert parsed["flash"]["total"] == 32256
    assert parsed["sram"]["used"] == 1111
    assert parsed["sram"]["total"] == 2048


def test_parse_memory_usage_returns_none_for_unmatched_text():
    compile_result = {"stdout": "No memory summary here", "stderr": ""}
    assert _parse_memory_usage(compile_result) is None

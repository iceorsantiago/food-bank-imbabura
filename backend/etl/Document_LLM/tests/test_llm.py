import pytest

from ie.llm import build_messages, extract, parse_json_array
from ie.prompt import SYSTEM_PROMPT


def test_parse_strips_fences_and_prose():
    assert parse_json_array('```json\n[{"a": 1}]\n```') == [{"a": 1}]
    assert parse_json_array('[{"x": NaN}]')[0]["x"] != 0  # NaN literal se acepta; schema lo normaliza


def test_parse_rejects_non_array():
    with pytest.raises(ValueError):
        parse_json_array("Hola, aquí tienes el resultado")
    with pytest.raises(ValueError):
        parse_json_array('{"a": 1}')


def test_extract_concatenates_and_retries_once():
    answers = iter(["basura", '[{"producto": "A"}]', '[{"producto": "B"}]'])
    chunks = [{"text": "1", "images": []}, {"text": "2", "images": []}]
    items = extract(chunks, complete=lambda c: next(answers))
    assert [i["producto"] for i in items] == ["A", "B"]


def test_extract_gives_up_after_one_retry():
    with pytest.raises(ValueError):
        extract([{"text": "1", "images": []}], complete=lambda c: "nope")


def test_messages_carry_system_prompt_text_and_images():
    msgs = build_messages({"text": "tabla", "images": ["data:image/png;base64,AAA"]}, vision=True)
    assert msgs[0] == {"role": "system", "content": SYSTEM_PROMPT}
    assert msgs[1]["content"] == [
        {"type": "text", "text": "tabla"},
        {"type": "image_url", "image_url": {"url": "data:image/png;base64,AAA"}},
    ]


def test_messages_drop_images_without_vision_model():
    msgs = build_messages({"text": "tabla", "images": ["data:image/png;base64,AAA"]})
    assert msgs[1]["content"] == [{"type": "text", "text": "tabla"}]


def test_prompt_is_the_spec():
    for needle in ("ESTRUCTURA Y COMPLETITUD DE LAS 18 CLAVES", "QR_8821",
                   "Vida útil estimada por categoría", "metadatos_proveedor"):
        assert needle in SYSTEM_PROMPT
    assert "\\_" not in SYSTEM_PROMPT  # sin escapes de markdown


def test_complete_contabiliza_los_tokens_gastados(monkeypatch):
    """Sin esto no se puede comparar el consumo contra la línea base."""
    from ie import llm
    from ie.catalog import STATS

    respuesta = type("R", (), {
        "usage": type("U", (), {"prompt_tokens": 120, "completion_tokens": 30})(),
        "choices": [type("C", (), {"message": type("M", (), {"content": "{}"})()})()]})()
    completions = type("Co", (), {"create": staticmethod(lambda **k: respuesta)})()
    monkeypatch.setattr(llm, "_client", lambda: type("Cl", (), {
        "chat": type("Ch", (), {"completions": completions})()})())
    llm.complete({"text": "hola", "images": []})
    assert STATS["prompt_tokens"] == 120 and STATS["completion_tokens"] == 30

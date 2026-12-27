"""Static-only checks for the optional DAWN Word module. Never launches Word."""

from pathlib import Path
import re
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
MODULE = HERE / "DAWNCitations.bas"
SOURCE_TAG = re.compile(r"DAWN[1-9][0-9]{0,8}")


def check(condition, message):
    if not condition:
        raise ValueError(message)


def check_module():
    source = MODULE.read_text(encoding="ascii")
    check(source.startswith('Attribute VB_Name = "DAWNCitations"\nOption Explicit\n'),
          "Missing import metadata or Option Explicit")
    code = "\n".join(s for s in source.splitlines() if not s.lstrip().startswith("'"))
    code = re.sub(r" _\n\s*", " ", code)
    check(max(map(len, code.splitlines())) < 1024, "Overlong VBA statement")
    procedures = re.findall(r"^(Public|Private) (Sub|Function) (\w+)\(", code, re.M)
    check([name for scope, _, name in procedures if scope == "Public"] ==
          ["DAWNInsertCitation", "DAWNRefreshCitations"], "Unexpected public entry point")
    check(len(procedures) == len(re.findall(r"^End (?:Sub|Function)$", code, re.M)),
          "Procedure boundaries changed")
    expressions = re.sub(r'"(?:[^"]|"")*"', '""', code).lower()
    forbidden = (
        r"\b(?:auto\w*|document_\w+|application|normaltemplate|global|shell|macscript|"
        r"applescripttask|filecopy|declare|open|kill|createobject|getobject|"
        r"urldownloadtofile|followhyperlink|environ|sendkeys|callbyname|execute|"
        r"save\w*|delete|unlink|paste|typetext|replaceall|insertbefore|insertafter)\b"
    )
    check(not re.search(forbidden, expressions), "Unexpected action or automatic entry point")
    check(not re.search(r"\.(?:text|code|result|locked)\s*=(?!=)", expressions),
          "Unexpected direct write to a range or field")
    check("ActiveDocument Is ThisDocument" in code, "Document guard missing")
    check(code.count(".Bibliography") == code.count("ActiveDocument.Bibliography.Sources") > 0,
          "Sources outside the active document")
    check(".Sources.Add" not in code and ".Fields.Update" not in code, "Bulk write or update")
    check("Selection.Start <> Selection.End" in code and "Selection.Type <> wdSelectionIP" in code,
          "Non-empty selections must be refused")
    insert = code.split("Public Sub DAWNInsertCitation()", 1)[1].split("End Sub", 1)[0]
    guards = ("If Not AtTextCursor()", "Selection.Range.Duplicate", "ChooseSource()",
              "If Not AtTextCursor()", "position.Start <> position.End",
              "If Not HasSource(sourceTag)", "ActiveDocument.Fields.Add(",
              "Range:=position", "Type:=wdFieldCitation", "Text:=sourceTag")
    for guard in guards:
        check(guard in insert, "Missing or reordered insertion guard: " + guard)
        insert = insert.split(guard, 1)[1]
    check(code.count("Fields.Add(") == 1, "Unexpected field creation")
    check('entry.Field("Title")' in code and "entry.Tag" in code, "Source lookup missing")
    check('If Not HasSource(words(1))' in code and 'If Not HasSource(words(i + 1))' in code,
          "Missing source validation")
    check('If words(i) <> "\\m"' in code and 'Trim$(item.Code.Text) = "BIBLIOGRAPHY"' in code,
          "Field allowlist changed")
    check("item.Locked" in code and "item.Code.Fields.Count" in code and
          "item.Result.Fields.Count" in code, "Locked or nested fields not excluded")
    check(re.search(r"If CanUpdate\(item, kind\) Then\s+If item\.Update Then", code),
          "Unchecked refresh")
    print("OK: ASCII module, two explicit entry points, document and field guards")


def check_docx(path):
    """Read a locally generated DAWN package, without invoking any field."""
    with ZipFile(path) as package:
        def part(name):
            check(package.getinfo(name).file_size <= 16 * 1024**2, "Oversized test XML")
            return ET.fromstring(package.read(name))

        sources = part("customXml/item1.xml")
        document = part("word/document.xml")
    tags = [e.text or "" for e in sources.findall(".//{*}Tag")]
    check(tags and len(tags) == len(set(tags)) and all(SOURCE_TAG.fullmatch(t) for t in tags),
          "Expected distinct DAWN source tags")
    clusters, bibliography = 0, 0
    for e in document.iterfind(".//{*}instrText"):
        raw = (e.text or "").strip()
        if raw == "BIBLIOGRAPHY":
            bibliography += 1
        elif raw.startswith("CITATION "):
            ids = raw.removeprefix("CITATION ").split(" \\m ")
            check(all(t in tags for t in ids), "Unknown or unsupported citation cluster")
            clusters += 1
    check(clusters and bibliography, "No active citations or bibliography")
    print(f"OK: {len(tags)} sources, {clusters} citation fields, {bibliography} bibliographies")


if __name__ == "__main__":
    check_module()
    for filename in sys.argv[1:]:
        check_docx(filename)

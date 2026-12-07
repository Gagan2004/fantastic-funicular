"""Generate a realistic sample candidate CV PDF (data/sample_cv.pdf) using ReportLab
so evaluators can test the end-to-end PDF upload & fact extraction workflow immediately.
"""

from pathlib import Path
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer

ROOT = Path(__file__).resolve().parent.parent
OUT_PDF = ROOT / "data" / "sample_cv.pdf"
OUT_TXT = ROOT / "data" / "sample_cv.txt"

SAMPLE_CV_SECTIONS = [
    ("Aarav Mehta", "Title"),
    ("Bengaluru, India  |  aarav.mehta@example.com  |  github.com/aaravmehta", "Meta"),
    ("EDUCATION", "Heading"),
    ("<b>IIT Bombay</b> — B.Tech in Computer Science & Engineering (2019 – 2023), CPI: 8.9/10<br/>"
     "Coursework: Distributed Systems, Machine Learning, Computer Networks, Compilers", "Body"),
    ("EXPERIENCE", "Heading"),
    ("<b>Razorpay</b> — Software Engineer, Payments Core (Jul 2023 – Present, Bengaluru)<br/>"
     "• Built high-throughput UPI intent routing services in Go and Python handling 1,800+ RPS.<br/>"
     "• Reduced p99 payment webhook latency by 34% via Redis pipelining and async retry queues.<br/><br/>"
     "<b>Rubrik</b> — Software Engineering Intern (May 2022 – Jul 2022, Bengaluru)<br/>"
     "• Implemented automated metadata indexing diagnostics in TypeScript and Go for cloud snapshots.", "Body"),
    ("PROJECTS & OPEN SOURCE", "Heading"),
    ("• <b>IndicAgent</b>: Open-source LLM voice and tool-calling workflow router built with Python, FastAPI, and ONNX.<br/>"
     "• <b>UPI-Recon</b>: Developer CLI and ledger reconciliation SDK for Indian fintech startups (420+ GitHub stars).", "Body"),
    ("SKILLS", "Heading"),
    ("Python, TypeScript, Go, React, FastAPI, PostgreSQL, Redis, Kubernetes, PyTorch, LLMs, AI Agents, APIs, Distributed Systems", "Body"),
    ("LEADERSHIP & INTERESTS", "Heading"),
    ("• Coordinator, IIT Bombay Entrepreneurship Cell (E-Cell) & Techfest AI Hackathon.<br/>"
     "• Interests: Open-Source Developer Tools, Fintech Infrastructure, Indic Voice AI, Half-Marathon Running, Chess.", "Body"),
]


def build_sample_cv() -> None:
    OUT_PDF.parent.mkdir(parents=True, exist_ok=True)
    doc = SimpleDocTemplate(
        str(OUT_PDF),
        pagesize=letter,
        leftMargin=0.7 * inch,
        rightMargin=0.7 * inch,
        topMargin=0.6 * inch,
        bottomMargin=0.6 * inch,
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle("CVTitle", parent=styles["Heading1"], fontSize=18, spaceAfter=4)
    meta_style = ParagraphStyle("CVMeta", parent=styles["Normal"], fontSize=9.5, spaceAfter=10, textColor="#4B5563")
    heading_style = ParagraphStyle("CVHead", parent=styles["Heading2"], fontSize=11, spaceBefore=8, spaceAfter=3)
    body_style = ParagraphStyle("CVBody", parent=styles["Normal"], fontSize=9.8, leading=13.5, spaceAfter=4)

    style_map = {
        "Title": title_style,
        "Meta": meta_style,
        "Heading": heading_style,
        "Body": body_style,
    }

    story = []
    plain_lines = []
    for text, kind in SAMPLE_CV_SECTIONS:
        story.append(Paragraph(text, style_map[kind]))
        if kind == "Heading":
            story.append(Spacer(1, 2))
        clean = text.replace("<b>", "").replace("</b>", "").replace("<br/>", "\n")
        plain_lines.append(clean)

    doc.build(story)
    OUT_TXT.write_text("\n\n".join(plain_lines) + "\n", encoding="utf-8")
    print(f"Generated {OUT_PDF} and {OUT_TXT}")


if __name__ == "__main__":
    build_sample_cv()

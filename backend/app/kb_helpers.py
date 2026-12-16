import os
import pypdf
import docx
from typing import Optional
from sqlalchemy.orm import Session
from app.config import settings
from app.db import CustomKnowledgeBase, CustomDocument, CustomDocumentChunk, SessionLocal
from app.embeddings import get_embedding
from app.storage import open_kb_file_for_processing

MIN_DIGITAL_CHARS_PER_PAGE = 50
MAX_OCR_PAGES_PER_DOC = 15


def extract_text_from_txt(file_path: str) -> str:
    """Reads raw text from a plain text file."""
    with open(file_path, "r", encoding="utf-8", errors="replace") as f:
        return f.read()


def _ocr_pdf_pages_with_gemini(file_path: str, page_indices: list[int]) -> dict[int, str]:
    """
    Renders only the specified sparse/scanned PDF pages to compact JPEG images
    and extracts text + Markdown tables via Gemini Vision (capped at MAX_OCR_PAGES_PER_DOC).
    """
    if not page_indices:
        return {}
    if not settings.GEMINI_API_KEY or settings.GEMINI_API_KEY == "your_gemini_api_key_here":
        return {}

    results: dict[int, str] = {}
    try:
        import fitz  # pymupdf
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=settings.GEMINI_API_KEY)
        pdf_doc = fitz.open(file_path)
        prompt = (
            "Transcribe all visible text from this document page accurately. "
            "Preserve any tables as clean Markdown tables. Output only the extracted content."
        )

        for idx in page_indices[:MAX_OCR_PAGES_PER_DOC]:
            if idx < 0 or idx >= len(pdf_doc):
                continue
            page = pdf_doc[idx]
            pix = page.get_pixmap(dpi=150)
            img_bytes = pix.tobytes("jpeg")
            try:
                resp = client.models.generate_content(
                    model=settings.GEMINI_CHAT_MODEL,
                    contents=[
                        types.Part.from_bytes(data=img_bytes, mime_type="image/jpeg"),
                        prompt,
                    ],
                    config=types.GenerateContentConfig(temperature=0.0),
                )
                if resp.text and resp.text.strip():
                    results[idx] = resp.text.strip()
            except Exception as page_err:
                print(f"Gemini OCR failed for page {idx + 1}: {page_err}")

        pdf_doc.close()
    except Exception as e:
        print(f"Selective OCR fallback skipped: {e}")

    return results


def extract_text_from_pdf(file_path: str) -> str:
    """
    Extracts text page by page from a PDF file using pypdf.
    Only sparse/scanned pages (< 50 chars) trigger selective Gemini OCR fallback.
    """
    page_texts: list[str] = []
    sparse_indices: list[int] = []

    with open(file_path, "rb") as f:
        reader = pypdf.PdfReader(f)
        for idx, page in enumerate(reader.pages):
            text = (page.extract_text() or "").strip()
            page_texts.append(text)
            if len(text) < MIN_DIGITAL_CHARS_PER_PAGE:
                sparse_indices.append(idx)

    if sparse_indices:
        print(
            f"PDF has {len(sparse_indices)} sparse/scanned page(s); "
            f"running selective Gemini OCR (max {MAX_OCR_PAGES_PER_DOC} pages)..."
        )
        ocr_results = _ocr_pdf_pages_with_gemini(file_path, sparse_indices)
        for idx, ocr_text in ocr_results.items():
            if idx < len(page_texts):
                page_texts[idx] = ocr_text

    return "\n\n".join(t for t in page_texts if t)


def extract_text_from_docx(file_path: str) -> str:
    """Extracts text from paragraphs and Markdown-formatted tables in a Word document."""
    doc = docx.Document(file_path)
    text_content = []
    for para in doc.paragraphs:
        if para.text.strip():
            text_content.append(para.text)
    for table in doc.tables:
        for row_idx, row in enumerate(table.rows):
            cells = [cell.text.strip().replace("\n", " ") for cell in row.cells]
            if any(cells):
                text_content.append("| " + " | ".join(cells) + " |")
                if row_idx == 0:
                    text_content.append("| " + " | ".join("---" for _ in cells) + " |")
    return "\n".join(text_content)

def chunk_text(text: str, chunk_size: int = 1000, chunk_overlap: int = 150) -> list[str]:
    """Chunks text into overlapping segments."""
    if not text.strip():
        return []
    
    chunks = []
    start = 0
    text_len = len(text)
    
    while start < text_len:
        end = start + chunk_size
        chunk = text[start:end]
        chunks.append(chunk)
        start += chunk_size - chunk_overlap
        
    return chunks

def process_kb_document(db: Optional[Session], kb_id: str, doc_id: str) -> bool:
    """
    Extracts text, chunks, embeds, and indexes a CustomDocument.
    Uses its own DB session when invoked as a background task so request sessions
    can close immediately.
    """
    owns_session = db is None
    if owns_session:
        db = SessionLocal()

    doc = db.query(CustomDocument).filter(CustomDocument.id == doc_id).first()
    if not doc:
        print(f"Error: CustomDocument {doc_id} not found in database.")
        if owns_session:
            db.close()
        return False

    # Update document status to processing
    doc.status = "processing"
    db.commit()

    try:
        ext = os.path.splitext(doc.filename)[1].lower()
        print(f"Ingesting document '{doc.filename}' (format {ext})...")

        with open_kb_file_for_processing(doc.file_path, doc.filename) as local_path:
            # 1. Extract Text
            if ext == ".txt":
                raw_text = extract_text_from_txt(local_path)
            elif ext == ".pdf":
                raw_text = extract_text_from_pdf(local_path)
            elif ext in [".docx", ".doc"]:
                raw_text = extract_text_from_docx(local_path)
            else:
                raise ValueError(f"Unsupported file format: {ext}")

        if not raw_text.strip():
            raise ValueError("No text content could be extracted from this document.")
            
        # 2. Chunk Text
        chunks = chunk_text(raw_text)
        print(f"Split '{doc.filename}' into {len(chunks)} chunks.")
        
        # Delete any existing chunks if re-processing
        db.query(CustomDocumentChunk).filter(CustomDocumentChunk.document_id == doc.id).delete()
        db.commit()
        
        # 3. Embed & Save Chunks
        for idx, chunk_text_block in enumerate(chunks):
            embedding = get_embedding(chunk_text_block)
            db_chunk = CustomDocumentChunk(
                document_id=doc.id,
                content=chunk_text_block,
                embedding=embedding
            )
            db.add(db_chunk)
            
        doc.status = "completed"
        doc.error_message = None
        db.commit()
        print(f"Document Ingestion Complete: '{doc.filename}'")
        
        # 4. Check KB overall status
        kb = db.query(CustomKnowledgeBase).filter(CustomKnowledgeBase.id == kb_id).first()
        if kb:
            # Check if all other docs in the KB are completed
            all_docs = db.query(CustomDocument).filter(CustomDocument.kb_id == kb_id).all()
            if all_docs and all(d.status == "completed" for d in all_docs):
                kb.status = "ready"
                db.commit()
                print(f"Vault status updated to 'ready' for KB: {kb.name}")
                
        return True
        
    except Exception as e:
        error_msg = str(e)
        print(f"Error processing custom document '{doc.filename}': {error_msg}")
        doc.status = "failed"
        doc.error_message = error_msg
        db.commit()
        
        # Update KB status to failed
        kb = db.query(CustomKnowledgeBase).filter(CustomKnowledgeBase.id == kb_id).first()
        if kb:
            kb.status = "failed"
            db.commit()

        return False
    finally:
        if owns_session:
            db.close()

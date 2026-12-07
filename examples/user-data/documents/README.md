# Documents

Copies of the documents that go with applications, and nothing else: staging copies from the
database into each job's staging folder, the only files the browser ever receives. Never put a
passport, ID, residence permit, token or recovery code here.

The database holds the documents; this folder only seeds an empty one. `documents.json` names
the files, what the employer sees each as, the language and the role types that get it, and the
order of the merged PDF (it is what `export_documents` writes beside the PDFs). In the example:

| File | What |
| --- | --- |
| `transcript.pdf` | The latest transcript of records |
| `enrollment-certificate.pdf` | The current enrollment certificate, sent for working-student and internship roles |

Each is one file for every application, whatever the posting's language; only the CV, the cover
letter and the merged PDF have a name per language. Each must be an unencrypted PDF, so it can be
merged into the attachments PDF.

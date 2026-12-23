// The words by which pages are read: control labels and field names in the languages the
// pipeline meets (English, German, French), and the URL shapes of sign-in pages. Kept in this
// one place so page reading, the job-board guard and the Submit gate agree on what a label means.
// Owns no decision; the callers decide what a match means for them.

/** LinkedIn's Easy Apply button. */
export const EASY_APPLY_LABEL = /easy\s*apply|einfach\s+bewerben|candidature\s+simplifiée/i;

/** A link or button to the company's own application page, as LinkedIn and boards label it. */
export const COMPANY_LINK_LABEL = /company('s)?\s+(web)?site|on\s+company|unternehmenswebsite|website\s+des\s+unternehmens|arbeitgeberwebsite|site\s+(web\s+)?de\s+l'entreprise/i;

/** A login, sign-in, checkpoint or verification page, by URL. */
export const LOGIN_URL = /\/(login|signin|sign-in|uas|checkpoint|challenge|auth|authwall|account\/login)\b|^https?:\/\/(login|secure|auth)\./i;

/** A path that is an application page. */
export const APPLY_PATH = /\/(apply|bewerb|bewerbung|application|candidature|postuler)\b/i;

/** A control that sends the application, by its whole label. */
export const SENDS_LABEL = /^(submit|send|senden|absenden|abschicken|einreichen|versenden|envoyer)\b|\b(submit|send)\s+(my\s+|your\s+|the\s+)?application\b|\bbewerbung\s+(jetzt\s+)?(senden|absenden|abschicken|versenden|einreichen)\b|\b(absenden|abschicken)\b|\benvoyer\s+(ma\s+)?candidature\b/i;

/** Labels of a send control that sends something else: a code, a link, a message. */
export const SENDS_OTHER = /\b(code|link|otp|verification|verify|bestätigung|bestätigen|message|nachricht|e-?mail)\b/i;

/** A control that starts, opens or goes on with an application. */
export const APPLY_ACTION_LABEL = /\bapply\b|bewerb|\bsubmit\b|absenden|abschicken|senden|\bsend\b|weiter\b|\bnext\b|continue|fortfahren|postuler|candidater|suivant|envoyer/i;

/** A file upload control: the browser's own label for an unlabelled one, or a CV upload. */
export const UPLOAD_LABEL = /choose\s+file|datei\s+auswählen|keine\s+datei|durchsuchen|browse|upload|hochladen|anhängen|attach|lebenslauf|\bresume\b|résumé|\bcv\b|télécharger|parcourir|choisir\s+un\s+fichier/i;

/** A field an applicant fills: a name, an address to answer to, a CV. */
export const APPLICANT_FIELD = /first\s*name|last\s*name|full\s*name|vorname|nachname|e-?mail|phone|telefon|handy|mobil|lebenslauf|\bresume\b|\bcv\b|prénom|\bnom\b|courriel|téléphone|anschreiben|cover\s+letter|lettre\s+de\s+motivation/i;

/** A password field, by its name. A login wall wherever it shows. */
export const PASSWORD_FIELD = /password|passwort|kennwort|mot\s+de\s+passe/i;

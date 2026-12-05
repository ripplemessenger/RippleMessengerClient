use serde::Serialize;

#[derive(Serialize, Clone, Debug)]
pub struct OcrLine {
    pub text: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OcrOutcome {
    pub text: String,
    pub lang: String,
    pub lines: Vec<OcrLine>,
    pub elapsed_ms: u64,
}

use crate::branches::default_fit;
use crate::types::{Fit, FitDocument, HistoryEntry};
use crate::util::millis;

pub const MAX_HISTORY: usize = 50;
const WINDOW_MS: i64 = 10 * 60 * 1000;

pub(crate) fn keep_in_history(document: &mut FitDocument, fit: Fit, now: &str, by: Option<&str>) {
    document.history.push(HistoryEntry { at: now.to_owned(), by: by.map(str::to_owned), fit, ..HistoryEntry::default() });
    let over = document.history.len().saturating_sub(MAX_HISTORY);
    document.history.drain(..over);
}

/// Call after a change with the fit as it was before. Keeps it when a new round of changes starts: the last one began over
/// ten minutes ago, or somebody else is at work now. Choosing among the alternatives is not a change. `now` is RFC 3339 in UTC; `by` names who made the change, `None` for the user.
pub fn record_history(previous: &Fit, document: &mut FitDocument, now: &str, by: Option<&str>) {
    if *previous == document.fit
        || (!document.alternatives.is_empty() && default_fit(previous, &document.alternatives) == default_fit(&document.fit, &document.alternatives)) {
        return;
    }
    let same_round = document.history.last().is_some_and(|last| {
        last.by.as_deref() == by && millis(&last.at).zip(millis(now)).is_some_and(|(then, now)| now - then <= WINDOW_MS)
    });
    if !same_round {
        keep_in_history(document, previous.clone(), now, by);
    }
}

/// Goes back to an earlier fit. The present one is kept too. False when there is no such entry.
pub fn restore_history(document: &mut FitDocument, index: usize, now: &str, by: Option<&str>) -> bool {
    let Some(entry) = document.history.get(index) else { return false };
    let present = std::mem::replace(&mut document.fit, entry.fit.clone());
    keep_in_history(document, present, now, by);
    true
}

use crate::types::{Library, Series};
use crate::util::{now, uid};

/// A fresh empty series document (`exfa/series@1`).
pub fn new_series(name: Option<&str>, id: Option<&str>) -> Series {
    let created = now();
    Series {
        format: "exfa/series@1".to_owned(),
        id: id.map(str::to_owned).unwrap_or_else(uid),
        name: name.unwrap_or("New series").to_owned(),
        created: Some(created.clone()),
        modified: Some(created),
        ..Series::default()
    }
}

/// The series a fit belongs to.
pub fn series_of<'a>(library: &'a Library, fit_id: &str) -> Vec<&'a Series> {
    library.series.values().filter(|series| series.members.iter().any(|member| member.fit_id == fit_id)).collect()
}

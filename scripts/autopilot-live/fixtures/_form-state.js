// Shared by the form fixtures: every named control's value, plus what the
// page recorded on submit.
window.__formState = (form) => {
  const values = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') values[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) values[el.name] = el.value; else if (!(el.name in values)) values[el.name] = null; }
    else values[el.name] = el.value;
  }
  return values;
};

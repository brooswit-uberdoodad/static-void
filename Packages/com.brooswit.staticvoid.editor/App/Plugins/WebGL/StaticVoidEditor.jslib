// Tells the editor's page whether anything isn't saved, so that it can ask
// before it is closed (project/app/page.js).
mergeInto(LibraryManager.library, {
  StaticVoidEditor_Unsaved: function (any) { window.staticVoidEditorUnsaved = any !== 0; }
});

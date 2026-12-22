<p align="center">
  <img src="https://raw.githubusercontent.com/euphmat/section-todo/HEAD/images/logo.png" alt="Section TODO: a tidy TODO list for your VS Code sidebar" width="600">
</p>

Section TODO is a simple TODO list that lives in the VS Code sidebar. Group your tasks into collapsible sections and keep them one click away while you work.

![Adding tasks, checking them off, creating a section, dragging a task to another section, and undoing a delete](https://raw.githubusercontent.com/euphmat/section-todo/HEAD/images/demo.gif)

## Installation

Requires VS Code 1.85 or later.

1. Open the Extensions view (Ctrl+Shift+X, or Cmd+Shift+X on macOS).
2. Search for "Section TODO" and select the one published by euphmat.
3. Select "Install".

You can also install it from the command line.

```bash
code --install-extension euphmat.section-todo
```

Your tasks are kept when the extension is updated.

## Usage

Select the checklist icon in the Activity Bar to open the list.

### Sections

- Add: select "+" at the top of the view, type a name, and press Enter.
- Collapse or expand: click the section name.
- Rename, delete completed tasks, or delete the section: select "…" on the right of the section, or right-click it.

The numbers next to a section name show completed tasks out of the total.

### Tasks

- Add: select "+" on the right of the section, type the task, and press Enter. You can keep adding tasks; press Esc to finish.
- Complete or reopen: select the checkbox.
- Edit: click the task text, change it, and press Enter. Press Esc to cancel.
- Delete: select the trash icon on the right of the task.

### Undo a delete

For 10 seconds after deleting something, you can restore it by selecting "Undo" at the bottom of the view.

### Reorder

Drag and drop tasks or sections. Tasks can also be moved to another section. To use the keyboard, select an item and press Alt+Up or Alt+Down (Option+Up or Option+Down on macOS).

## Where your data is stored

Tasks are saved in a `todo.json` file on your computer, and the same list is shown whichever folder you have open. If you have several windows open, changes appear in all of them.

On a standard setup, the file is in the following folder.

- Windows: `%APPDATA%\Code\User\globalStorage\euphmat.section-todo\`
- macOS: `~/Library/Application Support/Code/User/globalStorage/euphmat.section-todo/`
- Linux: `~/.config/Code/User/globalStorage/euphmat.section-todo/`

If the file cannot be read, an error is shown in the view. The file is never overwritten in that case, so its contents are not lost.

The file is not encrypted. Do not store passwords or other confidential information in your tasks.

## Security

- No third-party libraries. The extension has no npm dependencies, either at runtime or for development.
- No network access, and no external commands are run.
- Only the folder above is read and written. Files in the folder you have open are never accessed.
- A Content Security Policy (CSP) blocks the view from loading anything other than the bundled script and style sheet.
- Whatever you type is always treated as text, never as HTML.

## Development

There is no build step and no need to run `npm install`. With Node.js 20 or later, you can run the following commands.

Run the tests.

```bash
npm test
```

Create a `.vsix` file in the `dist` folder.

```bash
npm run package
```

The project is organized as follows.

- `src/extension.js`: activation and command registration
- `src/view.js`: manages the view and connects it to the data
- `src/actions.js`: operations on sections and tasks
- `src/store.js`: saving to and loading from the file
- `media/`: HTML, CSS, and script for the view
- `images/`: icon, logo, and demo animation
- `scripts/package.js`: creates the `.vsix` file
- `test/`: automated tests

Bug reports and suggestions are welcome on [GitHub Issues](https://github.com/euphmat/section-todo/issues).

## License

Released under the MIT License. See [LICENSE.txt](https://github.com/euphmat/section-todo/blob/HEAD/LICENSE.txt) for details.

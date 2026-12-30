// Adds a copy button to every code block of an article
const icon = (name) => `<svg aria-hidden="true"><use href="/copy.svg#${name}"></use></svg>`

// Called again by scripts/pages.ts for every page that is opened
window.copyButtons = () => {
  for (const pre of document.querySelectorAll("article pre:has(code)")) {
    // The button sits on a box around the code, so it stays in place when a long line is scrolled
    const box = document.createElement("div"), button = document.createElement("button")
    box.className = "snippet"
    button.type = "button"
    button.className = "copy"
    button.innerHTML = icon("empty")
    button.setAttribute("aria-label", "Copy the code")
    pre.replaceWith(box)
    box.append(pre, button)
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(pre.innerText.trimEnd())
      } catch {
        return
      }
      button.innerHTML = icon("filled")
      button.setAttribute("aria-label", "Copied")
      setTimeout(() => {
        button.innerHTML = icon("empty")
        button.setAttribute("aria-label", "Copy the code")
      }, 1500)
    })
  }
}
window.copyButtons()

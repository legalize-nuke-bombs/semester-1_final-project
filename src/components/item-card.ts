import { formatAvailability, hasAvailability } from '../domain/availability'
import { CATEGORY_LABELS } from '../models/types'
import type { Item } from '../models/types'

const template = document.createElement('template')
template.innerHTML = `
  <style>
    :host {
      display: block;
      min-width: 0;
      height: 100%;
    }

    * {
      box-sizing: border-box;
    }

    [hidden] {
      display: none !important;
    }

    .card {
      display: flex;
      flex-direction: column;
      min-width: 0;
      height: 100%;
      padding: 1.35rem;
      overflow: hidden;
      background: #fffefb;
      border: 1px solid #dedfd8;
      border-radius: 1.25rem;
      box-shadow: 0 0.5rem 1.8rem rgb(32 54 50 / 5%);
      transition: border-color 180ms ease, box-shadow 180ms ease, transform 180ms ease;
    }

    .card:hover {
      border-color: #9dbbb4;
      box-shadow: 0 0.9rem 2.2rem rgb(32 54 50 / 10%);
      transform: translateY(-3px);
    }

    .card--selected {
      background: #f5fbf8;
      border-color: #147d70;
      box-shadow: 0 0 0 2px rgb(20 125 112 / 12%), 0 0.9rem 2.2rem rgb(32 54 50 / 9%);
    }

    .card--unavailable {
      background: #faf9f6;
    }

    .card__top,
    .card__footer {
      display: flex;
      gap: 0.75rem;
      align-items: center;
      justify-content: space-between;
      min-width: 0;
    }

    .card__category,
    .card__selected {
      display: inline-flex;
      align-items: center;
      min-height: 1.75rem;
      padding: 0.25rem 0.65rem;
      font-size: 0.72rem;
      font-weight: 700;
      line-height: 1.2;
      border-radius: 999px;
    }

    .card__category--desks {
      color: #126458;
      background: #e2f1eb;
    }

    .card__category--rooms {
      color: #9a4d25;
      background: #fff0e4;
    }

    .card__category--booths {
      color: #625382;
      background: #eee9f7;
    }

    .card__selected {
      color: #fff;
      background: #147d70;
    }

    .card__title {
      margin: 1rem 0 0.55rem;
      overflow-wrap: anywhere;
      color: #173c37;
      font-family: Georgia, 'Times New Roman', serif;
      font-size: 1.35rem;
      line-height: 1.2;
    }

    .card__description,
    .card__feature-text,
    .card__availability {
      margin: 0;
    }

    .card__description {
      color: #596761;
      font-size: 0.92rem;
      line-height: 1.55;
      overflow-wrap: anywhere;
    }

    .card__feature {
      padding: 0.85rem 0;
      margin: 1rem 0;
      border-top: 1px solid #eceae4;
      border-bottom: 1px solid #eceae4;
    }

    .card__feature-label {
      display: block;
      margin-bottom: 0.3rem;
      color: #8b5a3d;
      font-size: 0.7rem;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }

    .card__feature-text {
      color: #344d47;
      font-size: 0.88rem;
      line-height: 1.45;
      overflow-wrap: anywhere;
    }

    .card__footer {
      align-items: flex-end;
      margin-top: auto;
    }

    .card__availability {
      display: grid;
      gap: 0.18rem;
      min-width: 0;
    }

    .card__availability-value {
      color: #1e4a43;
      font-size: 0.9rem;
    }

    .card__availability-hint {
      color: #77817c;
      font-size: 0.74rem;
    }

    .card__button {
      flex: 0 0 auto;
      min-height: 2.65rem;
      padding: 0.65rem 1rem;
      color: #fff;
      font: inherit;
      font-size: 0.85rem;
      font-weight: 750;
      cursor: pointer;
      background: #147d70;
      border: 0;
      border-radius: 0.75rem;
      transition: background-color 160ms ease, transform 160ms ease;
    }

    .card__button:hover:not(:disabled) {
      background: #0e665c;
      transform: translateY(-1px);
    }

    .card__button[aria-pressed='true'] {
      color: #126458;
      background: #dcefe8;
    }

    .card__button:disabled {
      color: #7a817e;
      cursor: not-allowed;
      background: #e8e8e3;
    }

    .card__button:focus-visible {
      outline: 3px solid #e9905c;
      outline-offset: 3px;
    }

    @media (max-width: 400px) {
      .card {
        padding: 1.1rem;
      }

      .card__footer {
        flex-wrap: wrap;
      }

      .card__button {
        width: 100%;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .card,
      .card__button {
        transition: none;
      }

      .card:hover,
      .card__button:hover:not(:disabled) {
        transform: none;
      }
    }
  </style>
  <article class="card">
    <div class="card__top">
      <span class="card__category"></span>
      <span class="card__selected" hidden>Выбрано</span>
    </div>
    <h3 class="card__title" id="item-title"></h3>
    <p class="card__description"></p>
    <div class="card__feature">
      <span class="card__feature-label">Особенность</span>
      <p class="card__feature-text"></p>
    </div>
    <div class="card__footer">
      <p class="card__availability">
        <strong class="card__availability-value"></strong>
        <span class="card__availability-hint">на одну сессию</span>
      </p>
      <button class="card__button" type="button" aria-pressed="false" aria-labelledby="choose-label item-title">
        <span id="choose-label">Выбрать</span>
      </button>
    </div>
  </article>
`

export class ItemCard extends HTMLElement {
  private currentItem: Item | null = null
  private currentSelected = false

  private readonly card: HTMLElement
  private readonly category: HTMLElement
  private readonly selectedMark: HTMLElement
  private readonly titleElement: HTMLElement
  private readonly description: HTMLElement
  private readonly feature: HTMLElement
  private readonly availability: HTMLElement
  private readonly availabilityHint: HTMLElement
  private readonly button: HTMLButtonElement
  private readonly buttonLabel: HTMLElement

  constructor() {
    super()
    const shadow = this.attachShadow({ mode: 'open' })
    shadow.append(template.content.cloneNode(true))

    this.card = requiredElement(shadow, '.card', HTMLElement)
    this.category = requiredElement(shadow, '.card__category', HTMLElement)
    this.selectedMark = requiredElement(shadow, '.card__selected', HTMLElement)
    this.titleElement = requiredElement(shadow, '.card__title', HTMLElement)
    this.description = requiredElement(shadow, '.card__description', HTMLElement)
    this.feature = requiredElement(shadow, '.card__feature-text', HTMLElement)
    this.availability = requiredElement(shadow, '.card__availability-value', HTMLElement)
    this.availabilityHint = requiredElement(shadow, '.card__availability-hint', HTMLElement)
    this.button = requiredElement(shadow, '.card__button', HTMLButtonElement)
    this.buttonLabel = requiredElement(shadow, '#choose-label', HTMLElement)
    this.render()
  }

  get item(): Item | null {
    return this.currentItem
  }

  set item(value: Item | null) {
    this.currentItem = value
    this.render()
  }

  get selected(): boolean {
    return this.currentSelected
  }

  set selected(value: boolean) {
    this.currentSelected = value
    this.render()
  }

  connectedCallback(): void {
    this.button.addEventListener('click', this.handleClick)
  }

  disconnectedCallback(): void {
    this.button.removeEventListener('click', this.handleClick)
  }

  private readonly handleClick = (): void => {
    const item = this.currentItem
    if (!item || !hasAvailability(item)) return

    this.dispatchEvent(
      new CustomEvent<{ id: string }>('defense-select', {
        detail: { id: item.id },
        bubbles: true,
        composed: true,
      }),
    )
  }

  private render(): void {
    const item = this.currentItem
    this.card.classList.toggle('card--selected', this.currentSelected)
    this.selectedMark.hidden = !this.currentSelected
    this.button.setAttribute('aria-pressed', String(this.currentSelected))

    if (!item) {
      this.category.textContent = ''
      this.titleElement.textContent = 'Загрузка предложения'
      this.description.textContent = ''
      this.feature.textContent = ''
      this.availability.textContent = ''
      this.button.disabled = true
      this.buttonLabel.textContent = 'Выбрать'
      return
    }

    this.category.textContent = CATEGORY_LABELS[item.category]
    this.category.className = `card__category card__category--${item.category}`
    this.titleElement.textContent = item.title
    this.description.textContent = item.description
    this.feature.textContent = item.feature
    this.availability.textContent = formatAvailability(item)
    this.availabilityHint.textContent = hasAvailability(item)
      ? 'на одну сессию'
      : 'все места заняты'
    this.card.classList.toggle('card--unavailable', !hasAvailability(item))
    this.button.disabled = !hasAvailability(item)
    this.buttonLabel.textContent = this.currentSelected
      ? 'Выбрано'
      : hasAvailability(item)
        ? 'Выбрать'
        : 'Нет мест'
  }
}

function requiredElement<T extends Element>(
  root: ParentNode,
  selector: string,
  Type: new () => T,
): T {
  const element = root.querySelector(selector)
  if (!(element instanceof Type)) {
    throw new Error(`Не найден элемент карточки: ${selector}`)
  }

  return element
}

if (!customElements.get('item-card')) {
  customElements.define('item-card', ItemCard)
}

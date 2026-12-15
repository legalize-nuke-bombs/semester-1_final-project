import { ApiError, cancelBooking, createBooking, getBookings, getItems } from '../api/client'
import { ItemCard } from '../components/item-card'
import { canBookQuantity, hasAvailability } from '../domain/availability'
import { validateBooking, valuesFromFormData } from '../domain/validation'
import type { BookingErrors, BookingValidationResult } from '../domain/validation'
import { type BookingStatus, CATEGORY_LABELS, isCategory } from '../models/types'
import type { Booking, BookingField, Item } from '../models/types'
import { clearDraft, loadDraft, saveDraft } from '../storage/draft'
import { DEFAULT_FILTERS, loadFilters, saveFilters } from '../storage/filters'
import type { Filters } from '../storage/filters'

type StatusTone = 'info' | 'loading' | 'success' | 'warning' | 'error'

interface Elements {
  appNotice: HTMLElement
  filtersForm: HTMLFormElement
  searchInput: HTMLInputElement
  categorySelect: HTMLSelectElement
  resetFilters: HTMLButtonElement
  resultCount: HTMLOutputElement
  catalogStatus: HTMLElement
  retryCatalog: HTMLButtonElement
  catalogGrid: HTMLElement
  selectionPanel: HTMLElement
  selectionTitle: HTMLElement
  selectionDescription: HTMLElement
  selectionCategory: HTMLElement
  selectionFeature: HTMLElement
  selectionCapacity: HTMLElement
  selectionRemaining: HTMLElement
  selectionWarning: HTMLElement
  form: HTMLFormElement
  itemIdInput: HTMLInputElement
  formSelectedTitle: HTMLElement
  nameInput: HTMLInputElement
  emailInput: HTMLInputElement
  quantityInput: HTMLInputElement
  commentInput: HTMLTextAreaElement
  commentCounter: HTMLOutputElement
  submit: HTMLButtonElement
  saveDraft: HTMLButtonElement
  clearForm: HTMLButtonElement
  formStatus: HTMLElement
  bookingsStatus: HTMLElement
  refreshBookings: HTMLButtonElement
  bookingList: HTMLUListElement
  errors: Record<BookingField, HTMLElement>
}

const BOOKING_FIELDS: BookingField[] = ['itemId', 'name', 'email', 'quantity', 'comment']
const DATE_FORMATTER = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

export class BookingController {
  private readonly el: Elements
  private items: Item[] = []
  private bookings: Booking[] = []
  private filters: Filters = { ...DEFAULT_FILTERS }
  private selectedId = ''
  private fieldErrors: BookingErrors = {}
  private hasLoadedItems = false
  private hasLoadedBookings = false
  private itemsLoading = false
  private bookingsLoading = false
  private postPending = false
  private started = false
  private catalogError: string | null = null
  private readonly cancellationPending = new Set<string>()
  private readonly storageMessages = new Map<string, string>()

  constructor() {
    this.el = collectElements()
    this.bindEvents()
    this.restoreFilters()
    this.restoreDraft()
    this.updateCommentLength()
    this.renderErrors()
    this.renderCatalog()
    this.renderSelection()
    this.renderSubmit()
    this.renderBookings()
  }

  start(): void {
    if (this.started) return
    this.started = true
    void Promise.all([this.loadItems(), this.loadBookings()])
  }

  private bindEvents(): void {
    this.el.filtersForm.addEventListener('submit', (event) => {
      event.preventDefault()
      this.updateFilters()
    })
    this.el.searchInput.addEventListener('input', () => this.updateFilters())
    this.el.categorySelect.addEventListener('change', () => this.updateFilters())
    this.el.resetFilters.addEventListener('click', () => this.resetFilters())
    this.el.retryCatalog.addEventListener('click', () => void this.loadItems())
    this.el.refreshBookings.addEventListener('click', () => void this.loadBookings())
    this.el.catalogGrid.addEventListener('defense-select', (event) => this.selectItem(event))
    this.el.form.addEventListener('submit', (event) => {
      event.preventDefault()
      void this.submitBooking()
    })
    this.el.saveDraft.addEventListener('click', () => this.saveCurrentDraft())
    this.el.clearForm.addEventListener('click', () => this.clearForm())
    this.el.nameInput.addEventListener('input', () => this.clearFieldError('name'))
    this.el.emailInput.addEventListener('input', () => this.clearFieldError('email'))
    this.el.quantityInput.addEventListener('input', () => this.clearFieldError('quantity'))
    this.el.commentInput.addEventListener('input', () => {
      this.clearFieldError('comment')
      this.updateCommentLength()
    })
  }

  private restoreFilters(): void {
    const result = loadFilters()
    this.filters = result.value
    this.el.searchInput.value = result.value.search
    this.el.categorySelect.value = result.value.category
    this.updateStorageMessage('filters-load', result.error)
  }

  private restoreDraft(): void {
    const result = loadDraft()
    this.updateStorageMessage('draft-load', result.error)
    if (!result.value) return

    this.selectedId = result.value.itemId
    this.el.itemIdInput.value = result.value.itemId
    this.el.nameInput.value = result.value.name
    this.el.emailInput.value = result.value.email
    this.el.quantityInput.value = result.value.quantity
    this.el.commentInput.value = result.value.comment
    this.setFormStatus('Черновик восстановлен. Место ещё не забронировано.', 'info')
  }

  private updateFilters(): void {
    const category = this.el.categorySelect.value
    this.filters = {
      search: this.el.searchInput.value,
      category: category === 'all' || isCategory(category) ? category : 'all',
    }
    this.updateStorageMessage('filters-save', saveFilters(this.filters))
    this.renderCatalog()
  }

  private resetFilters(): void {
    this.filters = { ...DEFAULT_FILTERS }
    this.el.searchInput.value = ''
    this.el.categorySelect.value = 'all'
    this.updateStorageMessage('filters-save', saveFilters(this.filters))
    this.renderCatalog()
  }

  private selectItem(event: Event): void {
    if (this.postPending || !(event instanceof CustomEvent)) return
    const detail: unknown = event.detail
    if (!isRecord(detail) || typeof detail.id !== 'string') return

    const item = this.items.find((candidate) => candidate.id === detail.id)
    if (!item || !hasAvailability(item)) return

    this.selectedId = item.id
    this.el.itemIdInput.value = item.id
    this.clearFieldError('itemId')
    this.renderCatalog()
    this.renderSelection()
    this.setFormStatus(`Выбрано: ${item.title}. Заполните данные заявки.`, 'info')
    this.el.nameInput.focus({ preventScroll: true })
  }

  private saveCurrentDraft(): void {
    const values = valuesFromFormData(new FormData(this.el.form))
    const error = saveDraft(values)
    this.updateStorageMessage('draft-save', error)

    if (error) {
      this.setFormStatus('Не удалось сохранить черновик. Данные остались в форме.', 'error')
      return
    }

    this.updateStorageMessage('draft-load', null)
    this.setFormStatus('Черновик сохранён. Место пока не забронировано.', 'success')
  }

  private clearForm(): void {
    this.el.form.reset()
    this.selectedId = ''
    this.el.itemIdInput.value = ''
    this.el.quantityInput.value = '1'
    this.fieldErrors = {}
    this.renderErrors()
    this.renderCatalog()
    this.updateCommentLength()
    this.renderSelection()

    const error = clearDraft()
    this.updateStorageMessage('draft-clear', error)
    this.setFormStatus(
      error
        ? 'Форма очищена, но сохранённый черновик удалить не удалось.'
        : 'Форма очищена. Заявки на сервере не изменились.',
      error ? 'warning' : 'info',
    )
  }

  private async submitBooking(): Promise<void> {
    if (this.postPending) return

    const validation = this.validateSubmission()
    this.fieldErrors = validation.errors
    this.renderErrors()

    if (!validation.data) {
      this.setFormStatus('Проверьте поля формы и выбор предложения.', 'error')
      return
    }

    this.postPending = true
    this.renderSubmit()
    this.setFormStatus('Сохраняем бронирование…', 'loading')

    try {
      let savedBooking: Booking
      try {
        savedBooking = await createBooking(validation.data)
      } catch (error) {
        if (error instanceof ApiError && (error.kind === 'network' || error.kind === 'malformed')) {
          this.setFormStatus(
            'Не удалось подтвердить сохранение. Обновите каталог и список заявок перед повтором. Введённые данные сохранены.',
            'warning',
          )
          return
        }

        if (error instanceof ApiError && error.code === 'CAPACITY_EXCEEDED') {
          await this.loadItems()
        }

        this.setFormStatus(
          `Не удалось сохранить бронирование. ${describeApiError(error)} Введённые данные сохранены.`,
          'error',
        )
        return
      }

      this.mergeBooking(savedBooking)
      this.clearFieldsAfterSuccess()
      this.setFormStatus('Бронирование сохранено. Обновляем сведения…', 'loading')

      const [itemsUpdated, bookingsUpdated] = await Promise.all([
        this.loadItems(),
        this.loadBookings(),
      ])

      if (itemsUpdated && bookingsUpdated) {
        this.setFormStatus('Готово! Бронирование сохранено.', 'success')
      } else {
        this.setFormStatus(
          'Бронирование сохранено, но обновить данные не удалось. Используйте кнопки обновления; повторно отправлять заявку не нужно.',
          'warning',
        )
      }
    } finally {
      this.postPending = false
      this.renderSubmit()
    }
  }

  private validateSubmission(): BookingValidationResult {
    const values = valuesFromFormData(new FormData(this.el.form))
    const result = validateBooking(values)
    const errors: BookingErrors = { ...result.errors }
    const selectedItem = this.items.find((item) => item.id === values.itemId)

    if (values.itemId && values.itemId !== this.selectedId) {
      errors.itemId = 'Выбор предложения изменился. Выберите его в каталоге ещё раз.'
    } else if (values.itemId && !selectedItem) {
      errors.itemId = this.hasLoadedItems
        ? 'Выбранное предложение больше недоступно. Выберите другое место.'
        : 'Каталог ещё не загружен. Обновите его перед отправкой заявки.'
    } else if (selectedItem && !hasAvailability(selectedItem)) {
      errors.itemId = 'В выбранном предложении не осталось свободных мест.'
    }

    if (
      selectedItem &&
      result.data &&
      hasAvailability(selectedItem) &&
      !canBookQuantity(selectedItem, result.data.quantity)
    ) {
      errors.quantity = `Сейчас можно забронировать не больше ${selectedItem.remaining}.`
    }

    if (Object.keys(errors).length > 0) {
      return { data: null, errors }
    }

    return result
  }

  private clearFieldsAfterSuccess(): void {
    this.el.nameInput.value = ''
    this.el.emailInput.value = ''
    this.el.quantityInput.value = '1'
    this.el.commentInput.value = ''
    this.fieldErrors = {}
    this.renderErrors()
    this.updateStorageMessage('draft-clear', clearDraft())
    this.updateStorageMessage('draft-save', null)
    this.updateCommentLength()
  }

  private async cancel(id: string): Promise<void> {
    if (this.cancellationPending.has(id)) return

    this.cancellationPending.add(id)
    this.renderBookings()
    this.setBookingsStatus('Отменяем бронирование…', 'loading')

    try {
      let cancelledBooking: Booking
      try {
        cancelledBooking = await cancelBooking(id)
      } catch (error) {
        this.setBookingsStatus(
          `Не удалось отменить бронирование. ${describeApiError(error)}`,
          'error',
        )
        return
      }

      this.mergeBooking(cancelledBooking)
      const [itemsUpdated, bookingsUpdated] = await Promise.all([
        this.loadItems(),
        this.loadBookings(),
      ])

      if (itemsUpdated && bookingsUpdated) {
        this.setBookingsStatus('Бронирование отменено. Свободные места обновлены.', 'success')
      } else {
        this.setBookingsStatus(
          'Бронирование отменено, но часть данных обновить не удалось. Повторите обновление списка и каталога.',
          'warning',
        )
      }
    } finally {
      this.cancellationPending.delete(id)
      this.renderBookings()
      this.el.refreshBookings.focus({ preventScroll: true })
    }
  }

  private async loadItems(): Promise<boolean> {
    this.itemsLoading = true
    this.catalogError = null
    this.renderCatalog()

    try {
      const items = await getItems()
      this.items = items
      this.hasLoadedItems = true
      return true
    } catch (error) {
      this.catalogError = `Не удалось загрузить каталог. ${describeApiError(error)}`
      return false
    } finally {
      this.itemsLoading = false
      this.renderCatalog()
      this.renderSelection()
      this.renderBookings()
    }
  }

  private async loadBookings(): Promise<boolean> {
    this.bookingsLoading = true
    this.el.refreshBookings.disabled = true
    this.setBookingsStatus(
      this.hasLoadedBookings ? 'Обновляем список бронирований…' : 'Загружаем бронирования…',
      'loading',
    )

    try {
      const bookings = await getBookings()
      this.bookings = sortBookings(bookings)
      this.hasLoadedBookings = true
      this.setBookingsStatus(
        bookings.length === 0 ? 'Заявок пока нет. Первая бронь появится здесь.' : '',
        'info',
      )
      return true
    } catch (error) {
      this.setBookingsStatus(
        `Не удалось ${this.hasLoadedBookings ? 'обновить' : 'загрузить'} список. ${describeApiError(error)}${
          this.hasLoadedBookings ? ' Показаны ранее загруженные данные.' : ''
        }`,
        'error',
      )
      return false
    } finally {
      this.bookingsLoading = false
      this.el.refreshBookings.disabled = false
      this.renderBookings()
    }
  }

  private mergeBooking(booking: Booking): void {
    this.bookings = sortBookings([
      booking,
      ...this.bookings.filter((candidate) => candidate.id !== booking.id),
    ])
    this.hasLoadedBookings = true
    this.renderBookings()
  }

  private renderCatalog(): void {
    const visibleItems = this.filteredItems()
    this.el.catalogGrid.setAttribute('aria-busy', String(this.itemsLoading))
    this.el.resultCount.textContent = this.hasLoadedItems
      ? `Показано ${visibleItems.length} ${plural(visibleItems.length, 'предложение', 'предложения', 'предложений')} из ${this.items.length}`
      : 'Загрузка предложений…'

    const cards = visibleItems.map((item) => {
      const card = document.createElement('item-card')
      if (!(card instanceof ItemCard)) {
        throw new Error('Элемент item-card не зарегистрирован')
      }

      card.item = item
      card.selected = item.id === this.selectedId
      return card
    })
    this.el.catalogGrid.replaceChildren(...cards)

    this.el.retryCatalog.hidden = this.itemsLoading || (!this.hasLoadedItems && !this.catalogError)
    this.el.retryCatalog.textContent = this.catalogError ? 'Повторить' : 'Обновить'
    if (this.itemsLoading) {
      this.setCatalogStatus(
        this.hasLoadedItems
          ? 'Обновляем каталог. Показаны ранее загруженные предложения.'
          : 'Загружаем доступные места…',
        'loading',
      )
    } else if (this.catalogError) {
      this.setCatalogStatus(
        `${this.catalogError}${this.hasLoadedItems ? ' Показаны ранее загруженные данные.' : ''}`,
        'error',
      )
    } else if (this.hasLoadedItems && this.items.length === 0) {
      this.setCatalogStatus('Каталог пока пуст. Попробуйте обновить его немного позже.', 'info')
    } else if (this.hasLoadedItems && visibleItems.length === 0) {
      this.setCatalogStatus(
        'По вашему запросу ничего не найдено. Измените условия или нажмите «Сбросить фильтры».',
        'warning',
      )
    } else if (this.hasLoadedItems) {
      this.setCatalogStatus('', 'info')
    } else {
      this.setCatalogStatus('Каталог готовится к загрузке…', 'info')
    }
  }

  private filteredItems(): Item[] {
    const query = this.filters.search.trim().toLocaleLowerCase('ru-RU')

    return this.items.filter((item) => {
      const matchesCategory =
        this.filters.category === 'all' || item.category === this.filters.category
      const matchesSearch =
        query.length === 0 || item.title.toLocaleLowerCase('ru-RU').includes(query)
      const matchesDescription =
        query.length == 0 || item.description.toLocaleLowerCase('ru-RU').includes(query)
      return matchesCategory && (matchesSearch || matchesDescription)
    })
  }

  private renderSelection(): void {
    const item = this.items.find((candidate) => candidate.id === this.selectedId)
    this.el.selectionPanel.classList.toggle('selection--empty', !item)
    this.el.selectionWarning.hidden = true
    this.el.selectionWarning.textContent = ''

    if (!this.selectedId) {
      this.el.selectionTitle.textContent = 'Место пока не выбрано'
      this.el.selectionDescription.textContent =
        'Нажмите «Выбрать» на подходящей карточке каталога.'
      this.el.selectionCategory.textContent = '—'
      this.el.selectionFeature.textContent = '—'
      this.el.selectionCapacity.textContent = '—'
      this.el.selectionRemaining.textContent = '—'
      this.el.formSelectedTitle.textContent = 'ничего не выбрано'
      return
    }

    if (!item) {
      this.el.selectionTitle.textContent = 'Предложение недоступно'
      this.el.selectionDescription.textContent =
        'Поля формы сохранены. Выберите другое предложение из каталога.'
      this.el.selectionCategory.textContent = '—'
      this.el.selectionFeature.textContent = '—'
      this.el.selectionCapacity.textContent = '—'
      this.el.selectionRemaining.textContent = '—'
      this.el.formSelectedTitle.textContent = 'выбранное предложение недоступно'
      this.el.selectionWarning.textContent = this.hasLoadedItems
        ? 'Выбранное предложение больше не существует. Отправка невозможна, пока вы не выберете другое.'
        : 'Выбранное предложение ещё не проверено. Дождитесь загрузки каталога или повторите запрос.'
      this.el.selectionWarning.hidden = false
      return
    }

    this.el.selectionTitle.textContent = item.title
    this.el.selectionDescription.textContent = item.description
    this.el.selectionCategory.textContent = CATEGORY_LABELS[item.category]
    this.el.selectionFeature.textContent = item.feature
    this.el.selectionCapacity.textContent = `${item.capacity} ${plural(item.capacity, 'место', 'места', 'мест')}`
    this.el.selectionRemaining.textContent = `${item.remaining} из ${item.capacity}`
    this.el.formSelectedTitle.textContent = item.title

    if (!hasAvailability(item)) {
      this.el.selectionWarning.textContent =
        'Свободные места закончились. Поля формы сохранены, но для заявки нужно выбрать другое предложение.'
      this.el.selectionWarning.hidden = false
    }
  }

  private updateCommentLength(): void {
    this.el.commentCounter.textContent = String(this.el.commentInput.value.length)
  }

  private renderErrors(): void {
    for (const field of BOOKING_FIELDS) {
      this.el.errors[field].textContent = this.fieldErrors[field] ?? ''
    }

    setAriaInvalid(this.el.nameInput, Boolean(this.fieldErrors.name))
    setAriaInvalid(this.el.emailInput, Boolean(this.fieldErrors.email))
    setAriaInvalid(this.el.quantityInput, Boolean(this.fieldErrors.quantity))
    setAriaInvalid(this.el.commentInput, Boolean(this.fieldErrors.comment))
  }

  private clearFieldError(field: BookingField): void {
    if (!this.fieldErrors[field]) return
    const nextErrors = { ...this.fieldErrors }
    delete nextErrors[field]
    this.fieldErrors = nextErrors
    this.renderErrors()
  }

  private renderSubmit(): void {
    this.el.submit.disabled = this.postPending
    this.el.saveDraft.disabled = this.postPending
    this.el.clearForm.disabled = this.postPending
    this.el.submit.textContent = this.postPending ? 'Сохраняем…' : 'Забронировать'
  }

  private renderBookings(): void {
    const cards = sortBookings(this.bookings).map((booking) => this.createBookingCard(booking))
    this.el.bookingList.replaceChildren(...cards)
  }

  private getBookingStatusLabel(status: BookingStatus) {
    if (status === 'active') {
      return 'Действует'
    }
    return 'Отменена'
  }

  private createBookingCard(booking: Booking): HTMLLIElement {
    const card = createElement('li', `booking-card booking-card--${booking.status}`)
    const header = createElement('div', 'booking-card__header')
    const person = createElement('div', 'booking-card__person')
    const avatar = createElement('span', 'booking-card__avatar')
    avatar.setAttribute('aria-hidden', 'true')
    avatar.textContent = booking.name.trim().charAt(0).toLocaleUpperCase('ru-RU') || '•'

    const name = createElement('h3', 'booking-card__name')
    name.textContent = booking.name
    person.append(avatar, name)

    const status = createElement(
      'span',
      `booking-card__status booking-card__status--${booking.status}`,
    )
    status.textContent = this.getBookingStatusLabel(booking.status)
    header.append(person, status)

    const details = createElement('dl', 'booking-card__details')
    const item = this.items.find((candidate) => candidate.id === booking.itemId)
    details.append(
      detailRow('Предложение', item?.title ?? 'Предложение недоступно'),
      detailRow(
        'Количество',
        `${booking.quantity} ${plural(booking.quantity, 'место', 'места', 'мест')}`,
      ),
      detailRow('Создана', formatDate(booking.createdAt)),
    )
    card.append(header, details)

    if (booking.comment.length > 0) {
      const comment = createElement('div', 'booking-card__comment')
      const label = createElement('span', 'booking-card__comment-label')
      label.textContent = 'Комментарий'
      const text = createElement('p', 'booking-card__comment-text')
      text.textContent = booking.comment
      comment.append(label, text)
      card.append(comment)
    }

    if (booking.status === 'active') {
      const actions = createElement('div', 'booking-card__actions')
      const button = createElement('button', 'button button--quiet booking-card__cancel')
      button.type = 'button'
      button.disabled = this.cancellationPending.has(booking.id)
      button.textContent = button.disabled ? 'Отменяем…' : 'Отменить бронирование'
      button.addEventListener('click', () => void this.cancel(booking.id))
      actions.append(button)
      card.append(actions)
    }

    return card
  }

  private setCatalogStatus(message: string, tone: StatusTone): void {
    setStatus(this.el.catalogStatus, message, tone, 'state-message')
  }

  private setBookingsStatus(message: string, tone: StatusTone): void {
    setStatus(this.el.bookingsStatus, message, tone, 'state-message')
  }

  private setFormStatus(message: string, tone: StatusTone): void {
    setStatus(this.el.formStatus, message, tone, 'form-status')
  }

  private updateStorageMessage(key: string, message: string | null): void {
    if (message) {
      this.storageMessages.set(key, message)
    } else {
      this.storageMessages.delete(key)
    }

    const messages = [...this.storageMessages.values()]
    this.el.appNotice.hidden = messages.length === 0
    this.el.appNotice.textContent = messages.join(' ')
  }
}

function collectElements(): Elements {
  return {
    appNotice: requiredElement('app-notice', HTMLElement),
    filtersForm: requiredElement('filters-form', HTMLFormElement),
    searchInput: requiredElement('search-input', HTMLInputElement),
    categorySelect: requiredElement('category-filter', HTMLSelectElement),
    resetFilters: requiredElement('reset-filters', HTMLButtonElement),
    resultCount: requiredElement('result-count', HTMLOutputElement),
    catalogStatus: requiredElement('catalog-status', HTMLElement),
    retryCatalog: requiredElement('retry-catalog', HTMLButtonElement),
    catalogGrid: requiredElement('catalog-grid', HTMLElement),
    selectionPanel: requiredElement('selection-panel', HTMLElement),
    selectionTitle: requiredElement('selection-title', HTMLElement),
    selectionDescription: requiredElement('selection-description', HTMLElement),
    selectionCategory: requiredElement('selection-category', HTMLElement),
    selectionFeature: requiredElement('selection-feature', HTMLElement),
    selectionCapacity: requiredElement('selection-capacity', HTMLElement),
    selectionRemaining: requiredElement('selection-remaining', HTMLElement),
    selectionWarning: requiredElement('selection-warning', HTMLElement),
    form: requiredElement('booking-form', HTMLFormElement),
    itemIdInput: requiredElement('booking-item-id', HTMLInputElement),
    formSelectedTitle: requiredElement('form-selected-title', HTMLElement),
    nameInput: requiredElement('booking-name', HTMLInputElement),
    emailInput: requiredElement('booking-email', HTMLInputElement),
    quantityInput: requiredElement('booking-quantity', HTMLInputElement),
    commentInput: requiredElement('booking-comment', HTMLTextAreaElement),
    submit: requiredElement('booking-submit', HTMLButtonElement),
    saveDraft: requiredElement('save-draft', HTMLButtonElement),
    clearForm: requiredElement('clear-form', HTMLButtonElement),
    formStatus: requiredElement('form-status', HTMLElement),
    bookingsStatus: requiredElement('bookings-status', HTMLElement),
    refreshBookings: requiredElement('refresh-bookings', HTMLButtonElement),
    bookingList: requiredElement('booking-list', HTMLUListElement),
    commentCounter: requiredElement('comment-counter', HTMLOutputElement),
    errors: {
      itemId: requiredElement('itemId-error', HTMLElement),
      name: requiredElement('name-error', HTMLElement),
      email: requiredElement('email-error', HTMLElement),
      quantity: requiredElement('quantity-error', HTMLElement),
      comment: requiredElement('comment-error', HTMLElement),
    },
  }
}

function requiredElement<T extends HTMLElement>(id: string, Type: new () => T): T {
  const element = document.getElementById(id)
  if (!(element instanceof Type)) {
    throw new Error(`Не найден обязательный элемент интерфейса: ${id}`)
  }

  return element
}

function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  element.className = className
  return element
}

function detailRow(label: string, value: string): HTMLDivElement {
  const row = createElement('div', 'booking-card__detail')
  const term = createElement('dt', 'booking-card__detail-label')
  const description = createElement('dd', 'booking-card__detail-value')
  term.textContent = label
  description.textContent = value
  row.append(term, description)
  return row
}

function setStatus(
  element: HTMLElement,
  message: string,
  tone: StatusTone,
  baseClass: string,
): void {
  element.className = `${baseClass} ${baseClass}--${tone}`
  element.textContent = message
  element.hidden = message.length === 0
  element.setAttribute('role', tone === 'error' ? 'alert' : 'status')
  element.setAttribute('aria-live', tone === 'error' ? 'assertive' : 'polite')
}

function setAriaInvalid(element: HTMLInputElement | HTMLTextAreaElement, invalid: boolean): void {
  if (invalid) {
    element.setAttribute('aria-invalid', 'true')
  } else {
    element.removeAttribute('aria-invalid')
  }
}

function sortBookings(bookings: Booking[]): Booking[] {
  return [...bookings].sort((left, right) => {
    const leftTime = Date.parse(left.createdAt)
    const rightTime = Date.parse(right.createdAt)
    if (Number.isNaN(leftTime) || Number.isNaN(rightTime)) return 0
    return rightTime - leftTime
  })
}

function formatDate(value: string): string {
  const time = Date.parse(value)
  return Number.isNaN(time) ? value || 'Время не указано' : DATE_FORMATTER.format(time)
}

function describeApiError(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Произошла непредвиденная ошибка.'

  const messages: Record<string, string> = {
    CAPACITY_EXCEEDED: 'Недостаточно свободных мест.',
    NOT_FOUND: 'Предложение или заявка не найдены.',
    VALIDATION_ERROR: 'Сервер не принял введённые данные.',
    STORAGE_ERROR: 'Сервер не смог сохранить данные.',
  }
  return (error.code ? messages[error.code] : undefined) ?? error.message
}

function plural(value: number, one: string, few: string, many: string): string {
  const remainder100 = Math.abs(value) % 100
  const remainder10 = remainder100 % 10
  if (remainder100 > 10 && remainder100 < 20) return many
  if (remainder10 > 1 && remainder10 < 5) return few
  if (remainder10 === 1) return one
  return many
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

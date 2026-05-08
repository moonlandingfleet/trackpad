class QuoteManager {
    constructor(elements) {
        this.elements = elements;
        this.lastQuoteDate = '';
        this.loadQuote();
    }

    async loadQuote() {
        try {
            const res = await fetch('/points.json');
            const quotes = await res.json();
            const q = quotes[Math.floor(Math.random() * quotes.length)];
            if (this.elements.quoteDisplay) {
                this.elements.quoteDisplay.textContent = `"${q.text}"`;
            }
            this.lastQuoteDate = new Date().toDateString();
        } catch (e) {
            console.error(CONFIG.LOG.QUOTE_PREFIX, 'Error:', e);
        }
    }

    maybeRefreshQuote() {
        const now = new Date();
        if (now.getHours() === CONFIG.QUOTE.REFRESH_HOUR && this.lastQuoteDate !== now.toDateString()) {
            this.loadQuote();
        }
    }
}

// Expose to global scope
if (typeof window !== 'undefined') {
    window.QuoteManager = QuoteManager;
}
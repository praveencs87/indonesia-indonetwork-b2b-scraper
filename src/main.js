import { armKillSwitch, disarmKillSwitch, shouldStop } from './utils/timeoutManager.js';
import { Actor, log } from 'apify';
import { CheerioCrawler } from 'crawlee';

await Actor.init();

try {
    const input = await Actor.getInput();
    const { 
        startUrls = [], 
        maxLeads = 100,
        proxyConfiguration 
    } = input || {};

    const proxyConfig = proxyConfiguration
        ? await Actor.createProxyConfiguration(proxyConfiguration)
        : undefined;

    log.info(`Searching Indonetwork (Indonesia)...`);
    await Actor.charge({ eventName: 'apify-actor-start', count: 1 });

    let extractedCount = 0;

    const crawler = new CheerioCrawler({
        proxyConfiguration: proxyConfig,
        maxConcurrency: 10,
        maxRequestRetries: 3,

        async requestHandler({ $, request, log, enqueueLinks }) {
            if (shouldStop() || extractedCount >= maxLeads) return;

            log.info(`Parsing directory page: ${request.url}`);
            
            const results = $('.card, .product, .company').toArray();
            
            for (const el of results) {
                if (shouldStop() || extractedCount >= maxLeads) break;

                const $el = $(el);
                
                // Get company name
                const businessName = $el.find('.company-name').text().trim();
                if (!businessName) continue;

                // Decode base64 phone/wa
                let phone = '';
                const waBase64 = $el.find('button.btn-wa').attr('data-text');
                const phoneBase64 = $el.find('button.btn-phone').attr('data-text');

                if (waBase64) {
                    phone = Buffer.from(waBase64, 'base64').toString('utf8');
                } else if (phoneBase64) {
                    phone = Buffer.from(phoneBase64, 'base64').toString('utf8');
                }

                const address = $el.find('.location').text().replace(/\s+/g, ' ').trim();
                
                // Get product title and URL if available
                const titleElement = $el.find('.title-name a');
                const title = titleElement.text().trim();
                const path = titleElement.attr('href') || '';
                const listingUrl = path ? new URL(path, 'https://www.indonetwork.co.id').toString() : request.url;

                const record = {
                    businessName,
                    productOrService: title || '',
                    address,
                    phone,
                    listingUrl,
                    country: 'Indonesia',
                    scrapedAt: new Date().toISOString()
                };

                await Actor.pushData(record);
                await Actor.charge({ eventName: 'lead-extracted', count: 1 });
                extractedCount++;
                log.info(`✅ Extracted: ${businessName} (${extractedCount}/${maxLeads})`);
            }

            // Pagination
            if (!shouldStop() && extractedCount < maxLeads && results.length > 0) {
                const nextLink = $('a[rel="next"], .pagination li:last-child a').attr('href');
                if (nextLink) {
                    const nextUrl = new URL(nextLink, 'https://www.indonetwork.co.id').toString();
                    await enqueueLinks({ urls: [nextUrl] });
                }
            }
        },
        async failedRequestHandler({ request, log }) {
            log.error(`Failed request: ${request.url}`);
        }
    });

    if (startUrls && startUrls.length > 0) {
        for (const req of startUrls) {
            await crawler.addRequests([{ url: typeof req === 'string' ? req : req.url }]);
        }
    } else {
        log.warning('No startUrls provided. Using default.');
        await crawler.addRequests([{ url: 'https://www.indonetwork.co.id/search?q=pipa' }]);
    }

    armKillSwitch(crawler);
    await crawler.run();
    disarmKillSwitch();

    log.info(`🎉 Done! Extracted ${extractedCount} Indonesian business leads from Indonetwork.`);

} catch (error) {
    console.error('CRASH:', error);
    throw error;
} finally {
    await Actor.exit();
}

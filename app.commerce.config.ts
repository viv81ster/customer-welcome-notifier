import { defineConfig } from '@adobe/aio-commerce-lib-app/config';

export default defineConfig({
  metadata: {
    id: 'customer-welcome-notifier',
    displayName: 'Customer Welcome Notifier',
    description: 'Notifies an external welcome service when a genuinely new Commerce customer account is created, via asynchronous Commerce eventing.',
    version: '1.0.0',
  },
  eventing: {
    commerce: [{
      provider: {
        label: 'Customer Welcome Events',
        description: 'Customer account save events for the welcome notifier.',
      },
      events: [{
        name: 'observer.customer_save_commit_after',
        label: 'Customer Saved After Commit',
        description: 'Send a welcome notification when a new customer account is committed.',
        fields: [
          { name: 'id' },
          { name: 'email' },
          { name: 'created_at' },
          { name: 'updated_at' },
        ],
        runtimeActions: ['customer-welcome/handle-customer-welcome'],
      }],
    }],
  },
});

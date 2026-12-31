import { z } from 'zod';

const egyptPhoneRegex = /^01[0125][0-9]{8}$/;

export const loginSchema = z.object({
  email: z.string().trim().min(1, 'required').email('invalid_email'),
  password: z.string().min(6, 'password_min'),
});

export const registerIndividualSchema = z
  .object({
    fullName: z.string().trim().min(2, 'required'),
    phone: z.string().trim().regex(egyptPhoneRegex, 'invalid_phone'),
    email: z.string().trim().email('invalid_email'),
    password: z.string().min(6, 'password_min'),
    confirmPassword: z.string().min(6, 'password_min'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'password_mismatch',
    path: ['confirmPassword'],
  });

export const registerCompanySchema = z
  .object({
    companyName: z.string().trim().min(2, 'required'),
    ownerName: z.string().trim().min(2, 'required'),
    phone: z.string().trim().regex(egyptPhoneRegex, 'invalid_phone'),
    email: z.string().trim().email('invalid_email'),
    password: z.string().min(6, 'password_min'),
    confirmPassword: z.string().min(6, 'password_min'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'password_mismatch',
    path: ['confirmPassword'],
  });

export const forgotPasswordSchema = z.object({
  email: z.string().trim().min(1, 'required').email('invalid_email'),
});

export const resetPasswordSchema = z
  .object({
    newPassword: z.string().min(6, 'password_min'),
    confirmPassword: z.string().min(6, 'password_min'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'password_mismatch',
    path: ['confirmPassword'],
  });

/**
 * Deposits and withdrawals require a customer name only while cash is unreceived.
 * Customer phone remains optional for both transaction types.
 */
export const createTransactionSchema = z
  .object({
    serviceType: z.enum(['wallet', 'instapay']),
    transactionType: z.enum(['withdrawal', 'deposit']),
    accountId: z.string().min(1, 'select_account'),
    customerName: z.string().trim().optional().or(z.literal('')),
    customerPhone: z.string().trim().optional().or(z.literal('')),
    amount: z
      .string()
      .trim()
      .min(1, 'required')
      .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, 'invalid_amount'),
    transactionStatus: z.enum(['received_cash', 'not_received_cash']),
    overrideReason: z.string().trim().optional().or(z.literal('')),
    notes: z.string().trim().optional().or(z.literal('')),
  })
  .superRefine((data, ctx) => {
    if (data.transactionStatus === 'not_received_cash' && !data.customerName?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'pending_customer_name_required',
        path: ['customerName'],
      });
    }
    if (data.customerPhone && data.customerPhone.trim().length > 0) {
      if (!egyptPhoneRegex.test(data.customerPhone.trim())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'invalid_phone',
          path: ['customerPhone'],
        });
      }
    }
  });

export const walletFormSchema = z.object({
  name: z.string().trim().min(2, 'required'),
  provider: z.enum(['Vodafone Cash', 'Orange Cash', 'Etisalat Cash', 'WE Pay', 'Other']),
  phoneNumber: z.string().trim().regex(egyptPhoneRegex, 'invalid_phone'),
  openingBalance: z
    .string()
    .trim()
    .refine((v) => v === '' || (!Number.isNaN(Number(v)) && Number(v) >= 0), 'invalid_amount'),
});

export const instapayFormSchema = z.object({
  name: z.string().trim().min(2, 'required'),
  ipaAddress: z.string().trim().min(3, 'required'),
  phoneNumber: z.string().trim().regex(egyptPhoneRegex, 'invalid_phone'),
  bankName: z.string().trim().min(2, 'required'),
  openingBalance: z
    .string()
    .trim()
    .refine((v) => v === '' || (!Number.isNaN(Number(v)) && Number(v) >= 0), 'invalid_amount'),
});

export const employeeFormSchema = z.object({
  fullName: z.string().trim().min(2, 'required'),
  phone: z.string().trim().regex(egyptPhoneRegex, 'invalid_phone'),
  email: z.string().trim().email('invalid_email'),
  role: z.enum(['admin', 'employee']),
});

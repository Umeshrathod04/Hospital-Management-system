-- ============================================================================
-- CareWell Hospital Management System - MySQL Database Schema
-- Compatible with MySQL 8.0+ / MariaDB 10.5+
-- ============================================================================

CREATE DATABASE IF NOT EXISTS hospital_management_system
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE hospital_management_system;

-- ----------------------------------------------------------------------------
-- Users Table (Patient Portal Authentication)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Users (
    User_ID INT UNSIGNED NOT NULL AUTO_INCREMENT,
    Full_Name VARCHAR(120) NOT NULL,
    Email VARCHAR(255) NOT NULL,
    Phone VARCHAR(20) NOT NULL,
    Password_Hash VARCHAR(255) NOT NULL,
    Role ENUM('patient', 'doctor', 'staff', 'admin') NOT NULL DEFAULT 'patient',
    Created_At TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (User_ID),
    UNIQUE KEY uq_users_email (Email),
    KEY idx_users_phone (Phone),
    KEY idx_users_role (Role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- Departments Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Departments (
    Department_ID VARCHAR(32) NOT NULL,
    Department_Name VARCHAR(120) NOT NULL,
    Description TEXT NOT NULL,
    Created_At TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Department_ID),
    UNIQUE KEY uq_department_name (Department_Name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- Doctors Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Doctors (
    Doctor_ID VARCHAR(32) NOT NULL,
    Doctor_Name VARCHAR(120) NOT NULL,
    Specialization VARCHAR(120) NOT NULL,
    Department_ID VARCHAR(32) NOT NULL,
    Created_At TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Doctor_ID),
    KEY idx_doctors_department (Department_ID),
    CONSTRAINT fk_doctors_department
        FOREIGN KEY (Department_ID) REFERENCES Departments (Department_ID)
        ON DELETE RESTRICT
        ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- Patients Table (Connected to Patient Registration & Patient Management)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Patients (
    Patient_ID VARCHAR(32) NOT NULL,
    User_ID INT UNSIGNED NULL,
    Full_Name VARCHAR(120) NOT NULL,
    Date_Of_Birth DATE NOT NULL,
    Gender ENUM('Female', 'Male', 'Non-binary', 'Prefer not to say', 'Other') NOT NULL,
    Email VARCHAR(255) NOT NULL,
    Phone VARCHAR(20) NOT NULL,
    Address TEXT NOT NULL,
    Created_At TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Patient_ID),
    UNIQUE KEY uq_patients_user_id (User_ID),
    UNIQUE KEY uq_patients_email (Email),
    KEY idx_patients_phone (Phone),
    CONSTRAINT fk_patients_user
        FOREIGN KEY (User_ID) REFERENCES Users (User_ID)
        ON DELETE CASCADE
        ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- Appointments Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Appointments (
    Appointment_ID VARCHAR(32) NOT NULL,
    Patient_ID VARCHAR(32) NOT NULL,
    Doctor_ID VARCHAR(32) NOT NULL,
    Appointment_Date DATE NOT NULL,
    Status ENUM('Scheduled', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Scheduled',
    Created_At TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Appointment_ID),
    KEY idx_appointments_patient (Patient_ID),
    KEY idx_appointments_doctor (Doctor_ID),
    CONSTRAINT fk_appointments_patient
        FOREIGN KEY (Patient_ID) REFERENCES Patients (Patient_ID)
        ON DELETE CASCADE
        ON UPDATE CASCADE,
    CONSTRAINT fk_appointments_doctor
        FOREIGN KEY (Doctor_ID) REFERENCES Doctors (Doctor_ID)
        ON DELETE RESTRICT
        ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- Bills Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Bills (
    Bill_ID VARCHAR(32) NOT NULL,
    Patient_ID VARCHAR(32) NOT NULL,
    Amount DECIMAL(10, 2) NOT NULL,
    Bill_Date DATE NOT NULL,
    Payment_Status ENUM('Pending', 'Partial', 'Paid') NOT NULL DEFAULT 'Pending',
    Created_At TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Bill_ID),
    KEY idx_bills_patient (Patient_ID),
    CONSTRAINT fk_bills_patient
        FOREIGN KEY (Patient_ID) REFERENCES Patients (Patient_ID)
        ON DELETE CASCADE
        ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- Payments Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Payments (
    Payment_ID VARCHAR(32) NOT NULL,
    Bill_ID VARCHAR(32) NOT NULL,
    Payment_Amount DECIMAL(10, 2) NOT NULL,
    Payment_Date DATE NOT NULL,
    Created_At TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (Payment_ID),
    KEY idx_payments_bill (Bill_ID),
    CONSTRAINT fk_payments_bill
        FOREIGN KEY (Bill_ID) REFERENCES Bills (Bill_ID)
        ON DELETE CASCADE
        ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
